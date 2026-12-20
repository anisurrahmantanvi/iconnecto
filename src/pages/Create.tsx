import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { safeSrc } from '@/lib/safeSrc'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Film, Globe, ImagePlus, Lock, MapPin, Music, Smile, Users, X } from 'lucide-react'
import { useMe } from '@/app/AuthProvider'
import { Avatar } from '@/components/ui/Avatar'
import { Button, IconButton } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { EmojiButton } from '@/components/ui/EmojiButton'
import { ErrorBanner } from '@/components/ui/Feedback'
import { PageHeader } from '@/components/ui/PageHeader'
import { useToast } from '@/components/ui/Toast'
import { useAsync } from '@/hooks/common'
import { insertAtCaret, restoreCaret, useAutosize } from '@/hooks/ui'
import { validateImage } from '@/lib/image'
import { errorMessage } from '@/lib/supabase'
import { myCommunities } from '@/services/communities'
import { attachPostAudio, listLibrary, removeUploadedAudio, uploadAudio, validateAudio, type AudioDraft, type MusicTrack } from '@/services/music'
import { useActingAs } from '@/lib/actingAs'
import { getPageBySlug, linkPagePost, myPageRole, type PageRow } from '@/services/pages'
import { addPostPeople, type PersonPick } from '@/services/postPeople'
import { listFriends } from '@/services/friends'
import { createPost, MAX_POST_IMAGES, MAX_POST_LENGTH } from '@/services/posts'
import type { PostVisibility } from '@/types/db'

const MAX_ORIGINAL_BYTES = 20 * 1024 * 1024 // the service compresses, then enforces the real 5 MB limit

/** The "18+" tick box is hidden for now (code kept). Admins can still mark a post sensitive. */
const SHOW_ADULT_TICK = false

export default function CreatePage() {
  const me = useMe()
  const navigate = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  const wantedCommunity = params.get('community') ?? ''
  const acting = useActingAs()
  const wantedPage = params.get('page') ?? acting
  const [asPage, setAsPage] = useState<PageRow | null>(null)
  useEffect(() => {
    if (!wantedPage) return
    let off = false
    void (async () => {
      try {
        const p = await getPageBySlug(wantedPage)
        if (!p || off) return
        const role = await myPageRole(p.id, me.id)
        if (role && !off) setAsPage(p)
      } catch { /* ignore */ }
    })()
    return () => { off = true }
  }, [wantedPage, me.id])

  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [communityId, setCommunityId] = useState('')
  const [visibility, setVisibility] = useState<PostVisibility>('public')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const audioPicker = useRef<HTMLInputElement>(null)
  const [audio, setAudio] = useState<AudioDraft | null>(null)
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [musicOpen, setMusicOpen] = useState(false)
  const [rights, setRights] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [sensitive, setSensitive] = useState(false)
  const [picks, setPicks] = useState<Record<string, 'tag' | 'collab'>>({})
  const friendsList = useAsync(() => listFriends(me.id, null), [me.id], `friends-pick:${me.id}`)
  const [tracks, setTracks] = useState<MusicTrack[] | null>(null)
  const [step, setStep] = useState<'write' | 'review'>('write')
  const [discard, setDiscard] = useState(false)
  const [placeOpen, setPlaceOpen] = useState(false)
  const [place, setPlace] = useState('')
  const [feelOpen, setFeelOpen] = useState(false)
  const [audOpen, setAudOpen] = useState(false)

  const communities = useAsync(() => myCommunities(me.id), [me.id])
  useAutosize(area, text, 320)

  // Preselect the community from ?community=… once we know the user really belongs to it.
  useEffect(() => {
    if (!wantedCommunity || !communities.data) return
    if (communities.data.some((c) => c.id === wantedCommunity)) setCommunityId(wantedCommunity)
  }, [wantedCommunity, communities.data])

  // Object URLs are created in an effect (and revoked in its cleanup) so React StrictMode's double-run stays safe.
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f))
    setPreviews(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [files])

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? [])
    e.target.value = ''
    const next = [...files]
    for (const f of picked) {
      if (next.length >= MAX_POST_IMAGES) {
        toast.error(`You can attach up to ${MAX_POST_IMAGES} photos.`)
        break
      }
      const problem = validateImage(f, { maxBytes: MAX_ORIGINAL_BYTES })
      if (problem) {
        toast.error(`${f.name}: ${problem}`)
        continue
      }
      next.push(f)
    }
    setFiles(next)
  }

  const openMusic = () => {
    setMusicOpen(true)
    if (tracks === null) void listLibrary().then(setTracks)
  }
  const onPickAudio = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    const problem = validateAudio(f)
    if (problem) return toast.error(problem)
    setAudioFile(f)
    setAudio({ audio_url: '', title: f.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Original audio', artist: null, source: 'upload' })
    setMusicOpen(false)
  }
  const pickTrack = (t: MusicTrack) => {
    setAudioFile(null)
    setAudio({ audio_url: t.audio_url, title: t.title, artist: t.artist, source: 'library' })
    setMusicOpen(false)
  }

  const canPost = (text.trim().length > 0 || files.length > 0) && text.length <= MAX_POST_LENGTH && !busy

  const submit = async () => {
    if (!canPost) return
    setBusy(true)
    setError(null)
    try {
      let draft = audio
      if (draft && audioFile) draft = { ...(await uploadAudio(me.id, audioFile)), title: draft.title }
      let id: string
      try {
        id = await createPost(me.id, { content: text, files, communityId: asPage ? null : communityId || null, visibility: asPage ? 'public' : visibility, sensitive })
      } catch (err) {
        if (draft) void removeUploadedAudio(draft)
        throw err
      }
      const chosen: PersonPick[] = asPage || communityId ? [] : Object.entries(picks).map(([userId, kind]) => ({ userId, kind }))
      if (chosen.length) {
        try { await addPostPeople(id, chosen) } catch (err) { toast.error(`Your post is published, but people could not be added: ${errorMessage(err)}`) }
      }
      if (asPage) {
        try {
          await linkPagePost(id, asPage.id)
        } catch (err) {
          toast.error(`Your post is published on your profile, but could not be posted as the page: ${errorMessage(err)}`)
        }
      }
      if (draft) {
        try {
          await attachPostAudio(id, draft)
        } catch (err) {
          toast.error(`Your post is published, but the music could not be added: ${errorMessage(err)}`)
        }
      }
      navigate(asPage ? `/page/${asPage.slug}` : `/p/${id}`, { replace: true })
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  const who = asPage ? asPage.name : me.display_name || me.username
  const audienceLabel = communityId ? 'Community' : visibility === 'public' ? 'Public' : visibility === 'followers' ? 'Friends only' : 'Only me'
  const AudIcon = communityId ? Users : visibility === 'public' ? Globe : visibility === 'followers' ? Users : Lock
  const opts: { v: PostVisibility; icon: typeof Globe; title: string; hint: string }[] = [
    { v: 'public', icon: Globe, title: 'Public', hint: 'Anyone can see your post' },
    { v: 'followers', icon: Users, title: 'Friends only', hint: 'Only your friends can see it' },
    { v: 'only_me', icon: Lock, title: 'Only me', hint: 'Just you, like a private note' },
  ]

  const addToText = (extra: string) => {
    setText((t) => (t + extra).slice(0, MAX_POST_LENGTH))
  }
  const hasDraft = text.trim().length > 0 || files.length > 0 || !!audio
  const leave = () => (hasDraft ? setDiscard(true) : navigate(-1))
  const FEELINGS = ['😊 Happy', '😍 Loved', '😎 Cool', '🥳 Celebrating', '😌 Peaceful', '🤩 Excited', '😢 Sad', '😴 Tired', '🙏 Thankful', '🤔 Thoughtful', '💪 Motivated', '😇 Blessed']

  const toolbar = (
    <div className="cw-bar">
      <button type="button" className="cw-ic" aria-label="Add photos" disabled={busy || files.length >= MAX_POST_IMAGES} onClick={() => picker.current?.click()}><ImagePlus size={26} /></button>
      <button type="button" className="cw-ic" aria-label="Share a video as a Reel" disabled={busy} onClick={() => navigate('/reels/new')}><Film size={26} /></button>
      <EmojiButton
        onPick={(emoji) => {
          const r = insertAtCaret(area.current, text, emoji, MAX_POST_LENGTH)
          setText(r.value)
          restoreCaret(area.current, r.caret)
        }}
      />
      <span className={`small cw-count ${text.length > MAX_POST_LENGTH * 0.9 ? '' : 'faint'}`} aria-live="polite">{text.length}/{MAX_POST_LENGTH}</span>
      <Button variant="primary" className="cw-next" disabled={!canPost} onClick={() => setStep('review')}>Next</Button>
    </div>
  )

  return (
    <>
      {step === 'write' ? (
        <div className="cw">
          <header className="cw-head">
            <button type="button" className="cw-x" aria-label="Close" onClick={leave}><X size={26} /></button>
            <h1>New post</h1>
            <span className="cw-x" aria-hidden />
          </header>
          {error ? <ErrorBanner>{error}</ErrorBanner> : null}
          <div className="cw-who">
            <Avatar src={asPage ? asPage.avatar_url : me.avatar_url} name={who} size="lg" />
            <div>
              <strong>{who}</strong>
              <span className="small muted" style={{ display: 'block' }}>{asPage ? 'Posting as your page (public)' : audienceLabel}</span>
            </div>
          </div>
          <div className="cw-chips" role="toolbar" aria-label="Add to your post">
            <button type="button" className="cw-chip" onClick={openMusic}><Music size={18} aria-hidden /> Music</button>
            <button type="button" className="cw-chip" onClick={() => setPlaceOpen(true)}><MapPin size={18} aria-hidden /> Location</button>
            <button type="button" className="cw-chip" onClick={() => setFeelOpen(true)}><Smile size={18} aria-hidden /> Feeling/activity</button>
            {!asPage ? <button type="button" className="cw-chip" onClick={() => setAudOpen(true)}><AudIcon size={18} aria-hidden /> {audienceLabel}</button> : null}
          </div>
          <textarea
            ref={area}
            className="cw-text"
            aria-label="Post text"
            placeholder="What's on your mind?"
            maxLength={MAX_POST_LENGTH}
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
          />
          {audio ? (
            <div className="glass row" style={{ padding: 10, borderRadius: 14 }}>
              <Music size={18} aria-hidden />
              <span className="grow truncate">{audio.title}{audio.source === 'library' && audio.artist ? ` · ${audio.artist}` : ''}</span>
              <IconButton label="Remove music" small onClick={() => { setAudio(null); setAudioFile(null) }}><X size={16} /></IconButton>
            </div>
          ) : null}
          {previews.length ? (
            <div className="upload-grid" aria-label="Attached photos">
              {previews.map((src, i) => (
                <div className="thumb" key={src}>
                  <img src={safeSrc(src)} alt={`Attachment ${i + 1}`} />
                  <button type="button" aria-label={`Remove photo ${i + 1}`} disabled={busy} onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}><X size={16} /></button>
                </div>
              ))}
            </div>
          ) : null}
          {toolbar}
        </div>
      ) : (
        <>
          <PageHeader title="Review & publish" back={false} actions={undefined} />
          <div className="cp">
            {error ? <ErrorBanner>{error}</ErrorBanner> : null}
            <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setStep('write')}>← Edit post</button>
            <section className="cp-card" aria-label="Preview post">
              <div className="cp-prev">
                <div className="cp-who">
                  <Avatar src={asPage ? asPage.avatar_url : me.avatar_url} name={who} size="sm" />
                  <strong className="grow">{who}</strong>
                  <AudIcon size={16} aria-hidden className="muted" />
                </div>
                <p className={text.trim() ? 'cp-prev__text' : 'cp-prev__text muted'}>{text.trim() || 'No text'}</p>
                {previews.length ? (
                  <div className="upload-grid" aria-label="Attached photos">
                    {previews.map((src, i) => (<div className="thumb" key={src}><img src={safeSrc(src)} alt={`Attachment ${i + 1}`} /></div>))}
                  </div>
                ) : null}
              </div>
            </section>

            <section className="cp-card" aria-label="Audience">
              <div className="cp-step"><h2>Who can see this?</h2></div>
              {asPage ? (
                <p className="small muted">Posting as <strong>{asPage.name}</strong>. Page posts are public and shown to the page's followers.</p>
              ) : (
                <>
                  {!communityId ? opts.map((o) => (
                    <button key={o.v} type="button" className="cp-opt" aria-pressed={visibility === o.v} disabled={busy} onClick={() => setVisibility(o.v)}>
                      <o.icon size={22} aria-hidden />
                      <span className="grow"><strong style={{ display: 'block' }}>{o.title}</strong><span className="small muted">{o.hint}</span></span>
                      {visibility === o.v ? <Check size={18} className="cp-tick" aria-hidden /> : null}
                    </button>
                  )) : null}
                  {communities.data && communities.data.length ? (
                    <div className="field" style={{ marginTop: 8 }}>
                      <label htmlFor="post-audience">Post to</label>
                      <select id="post-audience" className="input" value={communityId} disabled={busy} onChange={(e) => setCommunityId(e.target.value)}>
                        <option value="">Everyone (my profile)</option>
                        {communities.data.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
                      </select>
                    </div>
                  ) : null}
                </>
              )}
            </section>

            {!asPage && !communityId ? (
              <section className="cp-card" aria-label="Tag people">
                <strong style={{ display: 'block' }}>Tag friends or invite a co-author</strong>
                <span className="small muted">Tagged friends are shown on the post. A co-author must accept, then the post also appears on their profile. Up to 10 people.</span>
                <div className="col" style={{ gap: 6, marginTop: 8, maxHeight: 260, overflowY: 'auto' }}>
                  {(friendsList.data?.items ?? []).map((f) => {
                    const v = picks[f.id]
                    const set = (k: 'tag' | 'collab') => setPicks((o) => {
                      const n = { ...o }
                      if (n[f.id] === k) delete n[f.id]
                      else if (Object.keys(n).length < 10) n[f.id] = k
                      return n
                    })
                    return (
                      <div key={f.id} className="row" style={{ gap: 8 }}>
                        <span className="grow truncate">{f.display_name || f.username}</span>
                        <button type="button" className="chip" aria-pressed={v === 'tag'} disabled={busy} onClick={() => set('tag')}>Tag</button>
                        <button type="button" className="chip" aria-pressed={v === 'collab'} disabled={busy} onClick={() => set('collab')}>Collab</button>
                      </div>
                    )
                  })}
                  {friendsList.data && !friendsList.data.items.length ? <span className="small muted">Add friends first to tag them.</span> : null}
                </div>
              </section>
            ) : null}

            {SHOW_ADULT_TICK ? <section className="cp-card" aria-label="Sensitive content">
              <label className="cp-opt" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={sensitive} disabled={busy} onChange={(e) => setSensitive(e.target.checked)} style={{ width: 20, height: 20 }} />
                <span className="grow"><strong style={{ display: 'block' }}>This post has sensitive content (18+)</strong><span className="small muted">Adult or graphic content must be marked. It is hidden behind a cover until a viewer taps. Pornography is not allowed at all.</span></span>
              </label>
            </section> : null}

            <Button variant="primary" loading={busy} disabled={!canPost} onClick={() => setConfirm(true)} style={{ width: '100%', minHeight: 48 }}>
              {busy && files.length ? 'Uploading…' : 'Publish post'}
            </Button>
          </div>
        </>
      )}
      <input ref={picker} className="file-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple tabIndex={-1} aria-hidden onChange={onPick} />
      <input ref={audioPicker} className="file-hidden" type="file" accept="audio/*" tabIndex={-1} aria-hidden onChange={onPickAudio} />

      <ConfirmDialog open={discard} title="Discard this post?" message="Your text and photos will be lost." confirmLabel="Discard" danger onClose={() => setDiscard(false)} onConfirm={() => navigate(-1)} />

      <Dialog open={placeOpen} title="Add location" onClose={() => setPlaceOpen(false)}>
        <div className="col">
          <input className="input" aria-label="Place name" placeholder="Where are you? (e.g. Dhaka)" maxLength={60} value={place} onChange={(e) => setPlace(e.target.value)} />
          <Button variant="primary" disabled={!place.trim()} onClick={() => { addToText(`\n📍 ${place.trim()}`); setPlace(''); setPlaceOpen(false) }}>Add</Button>
        </div>
      </Dialog>

      <Dialog open={feelOpen} title="How are you feeling?" onClose={() => setFeelOpen(false)}>
        <div className="cw-feel">
          {FEELINGS.map((f) => (
            <button key={f} type="button" className="cp-opt" onClick={() => { const [emo, ...w] = f.split(' '); addToText(`\n${emo} feeling ${w.join(' ').toLowerCase()}`); setFeelOpen(false) }}>{f}</button>
          ))}
        </div>
      </Dialog>

      <Dialog open={audOpen} title="Who can see your post?" onClose={() => setAudOpen(false)}>
        <div className="col">
          {opts.map((o) => (
            <button key={o.v} type="button" className="cp-opt" aria-pressed={visibility === o.v && !communityId} onClick={() => { setVisibility(o.v); setCommunityId(''); setAudOpen(false) }}>
              <o.icon size={22} aria-hidden />
              <span className="grow"><strong style={{ display: 'block' }}>{o.title}</strong><span className="small muted">{o.hint}</span></span>
              {visibility === o.v && !communityId ? <Check size={18} className="cp-tick" aria-hidden /> : null}
            </button>
          ))}
          <p className="small muted">To post in a community, tap Next and choose it there.</p>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirm}
        title="Publish this post?"
        message={`It will be shown to: ${asPage ? 'followers of your page' : audienceLabel}.`}
        confirmLabel="Publish"
        onClose={() => setConfirm(false)}
        onConfirm={() => submit()}
      />

      <Dialog open={musicOpen} title="Add music" onClose={() => setMusicOpen(false)}>
        <div className="col">
          <strong>Your own audio</strong>
          <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            <span>I made this audio or I have permission to share it. Copyrighted songs may be removed.</span>
          </label>
          <Button variant="primary" disabled={!rights} onClick={() => audioPicker.current?.click()}>Choose audio file (max 8 MB)</Button>
          <strong style={{ marginTop: 8 }}>iConnecto music</strong>
          {tracks === null ? <p className="small muted">Loading…</p> : null}
          {tracks && !tracks.length ? <p className="small muted">No library tracks yet. We only add music we have the right to share.</p> : null}
          {tracks?.map((t) => (
            <button key={t.id} type="button" className="list-row" onClick={() => pickTrack(t)} style={{ textAlign: 'left' }}>
              <span className="grow"><strong style={{ display: 'block' }}>{t.title}</strong><span className="small muted">{t.artist ?? 'Unknown'} · {t.license}</span></span>
            </button>
          ))}
        </div>
      </Dialog>
    </>
  )
}
