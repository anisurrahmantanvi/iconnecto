import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { CalendarPlus, Eye, ExternalLink, FileText, Globe, MapPin, UserRound, X } from 'lucide-react'
import { setScreenSecure } from '@/lib/callKeeper'
import { PhotoViewer } from '@/components/ui/PhotoViewer'
import { useAsync } from '@/hooks/common'
import { eventIcs, openViewOnce, signedUrl, viewOnceState, type Att } from '@/lib/attach'

function Img({ path }: { path: string }) {
  const [open, setOpen] = useState(false)
  const { data, error } = useAsync(() => signedUrl(path), [path])
  if (error) return <div className="att-miss">Photo not available</div>
  if (!data) return <div className="att-img att-img--load" />
  return (
    <>
      <button type="button" className="att-imgbtn" aria-label="Open photo" onClick={() => setOpen(true)}>
        <img className="att-img" src={data} alt="Shared photo" loading="lazy" />
      </button>
      <PhotoViewer urls={[data]} index={open ? 0 : null} onIndexChange={() => {}} onClose={() => setOpen(false)} />
    </>
  )
}

const ONCE_SECONDS = 15

/** A photo that can be seen only once by each receiver. The picture is never kept in the chat after it is opened. */
function OnceImg({ messageId }: { messageId?: string }) {
  const [tick, setTick] = useState(0)
  const [shot, setShot] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [holding, setHolding] = useState(false)
  const [used, setUsed] = useState(0)
  const usedRef = useRef(0)
  const st = useAsync(() => (messageId ? viewOnceState(messageId) : Promise.resolve(null)), [messageId, tick])
  useEffect(() => {
    if (!shot) return
    setScreenSecure(true)
    usedRef.current = 0
    setUsed(0)
    const t = window.setTimeout(() => setShot(null), 45_000) // the link itself stops working after 45 seconds
    const hide = () => setHolding(false)
    document.addEventListener('visibilitychange', hide)
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', hide); setHolding(false); setScreenSecure(false); setTick((n) => n + 1) }
  }, [shot])
  // You can look for 15 seconds in total, and only while your finger is held on the screen.
  useEffect(() => {
    if (!shot || !holding) return
    const id = window.setInterval(() => {
      usedRef.current += 100
      setUsed(usedRef.current)
      if (usedRef.current >= ONCE_SECONDS * 1000) setShot(null)
    }, 100)
    return () => window.clearInterval(id)
  }, [shot, holding])
  const s = st.data
  const open = async () => {
    if (!messageId) return
    setMsg('')
    try { setShot(await openViewOnce(messageId)) } catch (e) {
      const c = e instanceof Error ? e.message : ''
      setMsg(c === 'opened' ? 'Already opened' : c === 'gone' ? 'Photo is gone' : 'Could not open. Try again.')
      setTick((n) => n + 1)
    }
  }
  const label = s === 'opened' ? 'Opened' : s === 'sent' ? 'View once photo · not opened yet' : 'View once photo · tap to open'
  return (
    <>
      <button type="button" className="att-card att-once" data-opened={s === 'opened'} disabled={s === 'opened' || s === 'sent' || !messageId} onClick={() => void open()}>
        <Eye size={22} aria-hidden />
        <span className="grow"><strong style={{ display: 'block' }}>{s === 'opened' ? 'Opened' : 'Photo'}</strong><span className="small muted">{msg || label}</span></span>
      </button>
      {shot ? createPortal(
        <div
          className="once-view"
          role="dialog"
          aria-label="View once photo"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={() => setHolding(true)}
          onPointerUp={() => setHolding(false)}
          onPointerCancel={() => setHolding(false)}
          onPointerLeave={() => setHolding(false)}
        >
          <img src={shot} alt="View once photo" draggable={false} style={{ visibility: holding ? 'visible' : 'hidden' }} />
          {!holding ? <span className="once-view__hint">Press and hold anywhere to see the photo</span> : null}
          <span className="once-view__bar" aria-hidden><span style={{ width: `${Math.max(0, 100 - (used / (ONCE_SECONDS * 10)))}%` }} /></span>
          <button type="button" className="once-view__x" aria-label="Close" onPointerDown={(e) => e.stopPropagation()} onClick={() => setShot(null)}><X size={22} aria-hidden /></button>
          <span className="once-view__note small">View once · {Math.max(0, Math.ceil(ONCE_SECONDS - used / 1000))}s of viewing left</span>
        </div>,
        document.body,
      ) : null}
    </>
  )
}

function FileLink({ path, name, size }: { path: string; name: string; size: number }) {
  const { data } = useAsync(() => signedUrl(path), [path])
  const mb = size > 1024 * 1024 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`
  return (
    <a className="att-card" href={data ?? undefined} target="_blank" rel="noopener noreferrer" download={name} aria-disabled={!data}>
      <FileText size={22} aria-hidden />
      <span className="grow"><strong className="truncate" style={{ display: 'block' }}>{name}</strong><span className="small muted">{mb}</span></span>
    </a>
  )
}

function Audio({ path, voice }: { path: string; voice: boolean }) {
  const { data } = useAsync(() => signedUrl(path), [path])
  return (
    <div className="att-audio">
      <span className="small muted">{voice ? '🎤 Voice message' : '🎵 Audio'}</span>
      {data ? <audio controls preload="none" src={data} /> : <div className="att-miss">Loading…</div>}
    </div>
  )
}

/** Renders the non-text part of a message: photo, file, audio, location, contact or event. */
export function AttBubble({ att, messageId }: { att: Att; messageId?: string }) {
  if (att.k === 'image' && att.o) return <OnceImg messageId={messageId} />
  if (att.k === 'image') return <Img path={att.p} />
  if (att.k === 'file') return <FileLink path={att.p} name={att.n} size={att.s} />
  if (att.k === 'audio' || att.k === 'voice') return <Audio path={att.p} voice={att.k === 'voice'} />
  if (att.k === 'loc') {
    const q = `${att.lat.toFixed(6)},${att.lng.toFixed(6)}`
    return (
      <a className="att-card" href={`https://www.openstreetmap.org/?mlat=${att.lat}&mlon=${att.lng}#map=16/${att.lat}/${att.lng}`} target="_blank" rel="noopener noreferrer">
        <MapPin size={22} aria-hidden />
        <span className="grow"><strong style={{ display: 'block' }}>Location</strong><span className="small muted">{q}</span></span>
        <ExternalLink size={16} aria-hidden />
      </a>
    )
  }
  if (att.k === 'contact') {
    return (
      <Link className="att-card" to={`/u/${att.u}`}>
        <UserRound size={22} aria-hidden />
        <span className="grow"><strong style={{ display: 'block' }}>{att.dn || att.u}</strong><span className="small muted">@{att.u} · iConnecto profile</span></span>
      </Link>
    )
  }
  const ev = att as Extract<Att, { k: 'event' }>
  const when = new Date(ev.at)
  return (
    <div className="att-card att-card--col">
      <span className="small muted">📅 Event</span>
      <strong>{ev.t}</strong>
      <span className="small">{Number.isNaN(when.getTime()) ? ev.at : when.toLocaleString()}{ev.w ? ` · ${ev.w}` : ''}</span>
      <button
        type="button"
        className="att-btn"
        onClick={() => {
          const blob = new Blob([eventIcs(ev.t, ev.at, ev.w)], { type: 'text/calendar' })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(blob)
          a.download = 'event.ics'
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 4000)
        }}
      >
        <CalendarPlus size={16} aria-hidden /> Add to calendar
      </button>
    </div>
  )
}

/** A web link in a message: shows only the site name (nothing is fetched from the other site). */
export function LinkCard({ text }: { text: string }) {
  const m = /https?:\/\/[^\s]+/i.exec(text)
  if (!m || /\/market\//i.test(m[0])) return null
  let host = ''
  try { host = new URL(m[0]).hostname.replace(/^www\./, '') } catch { return null }
  return (
    <a className="att-card att-link" href={m[0]} target="_blank" rel="noopener noreferrer nofollow">
      <Globe size={18} aria-hidden />
      <span className="grow"><span className="small muted" style={{ display: 'block' }}>Shared link</span><strong className="truncate" style={{ display: 'block' }}>{host}</strong></span>
      <ExternalLink size={16} aria-hidden />
    </a>
  )
}
