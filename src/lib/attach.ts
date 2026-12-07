import { supabase } from '@/lib/supabase'

/**
 * Attachments travel inside the normal message text: "::att::{json}" then an optional caption on the next line.
 * No database column is needed. Files live in the private `chat-media` bucket (path chatId/senderId/file).
 */
export type Att =
  | { k: 'image' | 'file' | 'audio' | 'voice'; p: string; n: string; s: number; d?: number; o?: 1 }
  | { k: 'loc'; lat: number; lng: number }
  | { k: 'contact'; u: string; dn?: string }
  | { k: 'event'; t: string; at: string; w?: string }

const PREFIX = '::att::'

export function encodeAtt(a: Att, caption = ''): string {
  return `${PREFIX}${JSON.stringify(a)}${caption.trim() ? `\n${caption.trim()}` : ''}`
}

export function parseAtt(content: string): { att: Att | null; text: string } {
  if (!content.startsWith(PREFIX)) return { att: null, text: content }
  const rest = content.slice(PREFIX.length)
  const nl = rest.indexOf('\n')
  const raw = nl === -1 ? rest : rest.slice(0, nl)
  try {
    const att = JSON.parse(raw) as Att
    if (!att || typeof att !== 'object' || !('k' in att)) throw new Error('bad')
    return { att, text: nl === -1 ? '' : rest.slice(nl + 1) }
  } catch {
    return { att: null, text: content }
  }
}

/** Short text for message lists, notifications and search. */
export function previewOf(content: string): string {
  const { att, text } = parseAtt(content)
  if (!att && content.startsWith(PREFIX)) {
    // The inbox keeps only the first 140 characters, which can cut the attachment text in half: read what we can.
    const k = /"k":"([a-z]+)"/.exec(content)?.[1]
    const once = /"o":1/.test(content)
    const label = k === 'image' ? (once ? '📷 View once photo' : '📷 Photo') : k === 'file' ? '📄 File' : k === 'audio' ? '🎵 Audio' : k === 'voice' ? '🎤 Voice message'
      : k === 'loc' ? '📍 Location' : k === 'contact' ? '👤 Contact' : k === 'event' ? '📅 Event' : '📎 Attachment'
    return label
  }
  if (!att) return content
  const label =
    att.k === 'image' ? (att.o ? '📷 View once photo' : '📷 Photo') : att.k === 'file' ? `📄 ${att.n}` : att.k === 'audio' ? '🎵 Audio' : att.k === 'voice' ? '🎤 Voice message'
    : att.k === 'loc' ? '📍 Location' : att.k === 'contact' ? `👤 Contact @${att.u}` : `📅 ${(att as Extract<Att, { k: 'event' }>).t}`
  return text ? `${label} ${text}` : label
}

export const MAX_UPLOAD = 10 * 1024 * 1024

function ext(name: string, type: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name)
  if (m) return m[1].toLowerCase()
  if (type.includes('jpeg')) return 'jpg'
  return type.split('/')[1]?.split(';')[0] ?? 'bin'
}

export async function uploadChatFile(chatId: string, userId: string, file: Blob, name: string, once = false): Promise<string> {
  if (file.size > MAX_UPLOAD) throw new Error('This file is bigger than 10 MB.')
  const path = `${chatId}/${userId}/${once ? 'once-' : ''}${crypto.randomUUID()}.${ext(name, file.type)}`
  const { error } = await supabase.storage.from('chat-media').upload(path, file, { contentType: (file.type || 'application/octet-stream').split(';')[0], upsert: false })
  if (error) throw new Error(error.message)
  return path
}

const urlCache = new Map<string, { url: string; at: number }>()
export async function signedUrl(path: string): Promise<string> {
  const hit = urlCache.get(path)
  if (hit && Date.now() - hit.at < 45 * 60_000) return hit.url
  const { data, error } = await supabase.storage.from('chat-media').createSignedUrl(path, 3600)
  if (error || !data) throw new Error(error?.message ?? 'Could not open the file.')
  urlCache.set(path, { url: data.signedUrl, at: Date.now() })
  return data.signedUrl
}

export type OnceState = 'new' | 'opened' | 'sent' | null
export async function viewOnceState(messageId: string): Promise<OnceState> {
  const { data, error } = await supabase.rpc('view_once_state', { p_message: messageId })
  return error ? null : ((data as OnceState) ?? null)
}

/** Opens a view-once photo: a link that works for under a minute. Throws 'opened' if this person has already seen it. */
export async function openViewOnce(messageId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('view-once', { body: { message_id: messageId } })
  if (!error && data?.url) return data.url as string
  let code = 'failed'
  try { const b = await (error as { context?: Response } | null)?.context?.json(); if (b?.error) code = String(b.error) } catch { /* generic */ }
  throw new Error(code)
}

/** Shrink big camera photos before upload (max 1600px, JPEG). Falls back to the original file. */
export async function compressImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale)
    c.height = Math.round(bmp.height * scale)
    c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82))
    return blob && blob.size < file.size ? blob : file
  } catch {
    return file
  }
}

/** Calendar file for an event card. */
export function eventIcs(t: string, at: string, w?: string): string {
  const d = new Date(at)
  const f = (x: Date) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//iConnecto//EN', 'BEGIN:VEVENT', `UID:${crypto.randomUUID()}@iconnecto`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(d)}`, `DTEND:${f(new Date(d.getTime() + 3600_000))}`, `SUMMARY:${esc(t)}`, ...(w ? [`LOCATION:${esc(w)}`] : []), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
}
