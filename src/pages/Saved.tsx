import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bookmark, FolderPlus, Plus, Trash2 } from 'lucide-react'
import { useMe } from '@/app/AuthProvider'
import { PostFeed } from '@/components/feed/PostFeed'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageHeader } from '@/components/ui/PageHeader'
import { useToast } from '@/components/ui/Toast'
import { collectionPostIds, createCollection, deleteCollection, listCollections, setInCollection, type Collection } from '@/services/collections'
import { fetchSavedPosts } from '@/services/posts'
import type { PostView } from '@/types/db'

/** Pick which of your saved posts belong in this collection. */
function Picker({ collectionId, onDone }: { collectionId: string; onDone: () => void }) {
  const me = useMe()
  const toast = useToast()
  const [posts, setPosts] = useState<PostView[] | null>(null)
  const [inside, setInside] = useState<Set<string>>(new Set())
  useEffect(() => {
    let off = false
    Promise.all([fetchSavedPosts(me.id, null), collectionPostIds(collectionId)])
      .then(([p, ids]) => { if (!off) { setPosts(p.items); setInside(ids) } })
      .catch(() => { if (!off) setPosts([]) })
    return () => { off = true }
  }, [me.id, collectionId])
  const toggle = async (id: string) => {
    const on = !inside.has(id)
    setInside((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
    try { await setInCollection(collectionId, id, on) } catch (e) {
      setInside((s) => { const n = new Set(s); if (on) n.delete(id); else n.add(id); return n })
      toast.show(e instanceof Error ? e.message : 'Could not update')
    }
  }
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row"><strong className="grow">Choose saved posts</strong><button type="button" className="btn btn--primary" onClick={onDone}>Done</button></div>
      {posts === null ? <p className="muted">Loading…</p> : posts.length === 0 ? <p className="muted">Save some posts first, then add them here.</p> : posts.map((p) => (
        <label key={p.id} className="list-row" style={{ gap: 10 }}>
          <input type="checkbox" checked={inside.has(p.id)} onChange={() => toggle(p.id)} />
          <span className="grow truncate">{(p.content || 'Photo post').slice(0, 90)} <span className="small muted">· {p.author?.display_name || p.author?.username}</span></span>
        </label>
      ))}
    </div>
  )
}

export default function SavedPage() {
  const toast = useToast()
  const [cols, setCols] = useState<Collection[]>([])
  const [active, setActive] = useState<string>('')
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [picking, setPicking] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [rev, setRev] = useState(0)
  const reload = useCallback(() => { listCollections().then(setCols) }, [])
  useEffect(() => { reload() }, [reload])
  const current = cols.find((c) => c.id === active)

  const add = async () => {
    if (!name.trim()) return
    try {
      const c = await createCollection(name)
      setName(''); setNaming(false); setCols((l) => [...l, c]); setActive(c.id); setPicking(true)
    } catch (e) { toast.show(e instanceof Error ? e.message : 'Could not create') }
  }
  const remove = async () => {
    if (!current) return
    try { await deleteCollection(current.id); setActive(''); reload(); toast.show('Collection deleted (posts stay saved)') }
    catch (e) { toast.show(e instanceof Error ? e.message : 'Could not delete') }
    setConfirmDel(false)
  }

  return (
    <>
      <PageHeader title="Saved" back="/settings" />
      <div className="stack">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className={`chip ${!active ? 'chip--on' : ''}`} aria-pressed={!active} onClick={() => { setActive(''); setPicking(false) }}>All</button>
          {cols.map((c) => (
            <button key={c.id} type="button" className={`chip ${active === c.id ? 'chip--on' : ''}`} aria-pressed={active === c.id} onClick={() => { setActive(c.id); setPicking(false) }}>{c.name}</button>
          ))}
          <button type="button" className="chip" onClick={() => setNaming((v) => !v)}><FolderPlus size={14} aria-hidden /> New</button>
        </div>
        {naming ? (
          <div className="row" style={{ gap: 8 }}>
            <input className="input grow" value={name} maxLength={40} placeholder="Collection name" aria-label="Collection name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }} />
            <button type="button" className="btn btn--primary" onClick={() => void add()}>Create</button>
          </div>
        ) : null}
        {current ? (
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn--ghost" onClick={() => { setPicking((v) => !v); setRev((n) => n + 1) }}><Plus size={16} aria-hidden /> Add saved posts</button>
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmDel(true)}><Trash2 size={16} aria-hidden /> Delete collection</button>
          </div>
        ) : null}
        {current && picking ? <Picker collectionId={current.id} onDone={() => { setPicking(false); setRev((n) => n + 1) }} /> : null}
        {current ? (
          <PostFeed
            source={{ kind: 'collection', collectionId: current.id }}
            refreshKey={rev}
            empty={{ icon: <Bookmark size={28} />, title: 'This collection is empty', body: 'Tap "Add saved posts" to put some of your saved posts here.' }}
          />
        ) : (
          <PostFeed
            source={{ kind: 'saved' }}
            removeWhenUnsaved
            empty={{
              icon: <Bookmark size={28} />,
              title: 'Nothing saved yet',
              body: 'Tap the bookmark on any post to keep it here. Only you can see this list.',
              action: <Link to="/discover?tab=posts" className="btn btn--primary">Find posts</Link>,
            }}
          />
        )}
      </div>
      <ConfirmDialog open={confirmDel} title="Delete this collection?" message="The posts stay in your saved list; only the folder is removed." confirmLabel="Delete" danger onConfirm={() => void remove()} onClose={() => setConfirmDel(false)} />
    </>
  )
}
