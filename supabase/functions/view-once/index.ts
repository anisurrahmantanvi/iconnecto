// view-once: opens a "view once" chat photo for a receiver.
// The photo file is not readable by anyone but the sender (storage policy). This function checks that the caller is another member of the chat,
// records the view, and returns a link that works for 45 seconds. A second try later is refused. If every other member has seen it, the file is deleted.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL')!
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const AGAIN_MS = 60_000 // a broken network may retry within a minute

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'method' })

  const auth = req.headers.get('Authorization') ?? ''
  const who = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: u } = await who.auth.getUser()
  const uid = u?.user?.id
  if (!uid) return json(401, { error: 'sign_in' })

  let mid = ''
  try { mid = String(((await req.json()) as { message_id?: string }).message_id ?? '') } catch { return json(400, { error: 'bad' }) }
  if (!/^[0-9a-f-]{36}$/i.test(mid)) return json(400, { error: 'bad' })

  const { data: m } = await admin.from('messages').select('id, chat_id, sender_id, content').eq('id', mid).maybeSingle()
  if (!m) return json(404, { error: 'gone' })
  if (m.sender_id === uid) return json(403, { error: 'sender' })
  const { data: member } = await admin.from('chat_members').select('user_id').eq('chat_id', m.chat_id).eq('user_id', uid).maybeSingle()
  if (!member) return json(403, { error: 'not_member' })

  const text = String(m.content ?? '')
  if (!text.startsWith('::att::')) return json(400, { error: 'bad' })
  const first = text.slice(7).split('\n')[0]
  let att: { k?: string; p?: string; o?: number }
  try { att = JSON.parse(first) } catch { return json(400, { error: 'bad' }) }
  const path = String(att.p ?? '')
  if (att.k !== 'image' || att.o !== 1 || !path.startsWith(`${m.chat_id}/${m.sender_id}/once-`) || path.includes('..')) return json(400, { error: 'bad' })

  const { data: seen } = await admin.from('view_once_views').select('viewed_at').eq('message_id', mid).eq('viewer_id', uid).maybeSingle()
  if (seen) {
    if (Date.now() - new Date(seen.viewed_at).getTime() > AGAIN_MS) return json(410, { error: 'opened' })
  } else {
    const { error } = await admin.from('view_once_views').insert({ message_id: mid, viewer_id: uid })
    if (error) {
      // Two taps at once: the other one won. Treat it like a retry.
      const { data: again } = await admin.from('view_once_views').select('viewed_at').eq('message_id', mid).eq('viewer_id', uid).maybeSingle()
      if (!again) return json(500, { error: 'try_again' })
    }
  }

  const { data: link, error: le } = await admin.storage.from('chat-media').createSignedUrl(path, 45)
  if (le || !link) return json(404, { error: 'gone' })

  // When everyone else in the chat has seen it, delete the file shortly after.
  try {
    const { data: members } = await admin.from('chat_members').select('user_id').eq('chat_id', m.chat_id)
    const { data: views } = await admin.from('view_once_views').select('viewer_id').eq('message_id', mid)
    const need = (members ?? []).filter((x) => x.user_id !== m.sender_id).map((x) => x.user_id as string)
    const got = new Set((views ?? []).map((x) => x.viewer_id as string))
    if (need.length && need.every((x) => got.has(x))) {
      const del = (async () => { await new Promise((r) => setTimeout(r, 90_000)); await admin.storage.from('chat-media').remove([path]) })()
      const rt = (globalThis as unknown as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
      if (rt) rt.waitUntil(del)
    }
  } catch { /* the file stays unreadable anyway */ }

  return json(200, { url: link.signedUrl, seconds: 45 })
})
