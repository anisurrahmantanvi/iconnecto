import { useCallback, useEffect, useState } from 'react'
import { addSearch, clearSearchHistory, getSearchHistory, removeSearch } from '@/lib/searchHistory'
import { Link, useSearchParams } from 'react-router-dom'
import { Handshake, Plus, Sparkles, Users } from 'lucide-react'
import type { Page, ProfileLite } from '@/types/db'
import { useMe } from '@/app/AuthProvider'
import { CommunityList } from '@/components/communities/CommunityList'
import { PostFeed } from '@/components/feed/PostFeed'
import { ReelStrip } from '@/components/feed/ReelStrip'
import { UserList } from '@/components/profile/UserList'
import { PageHeader } from '@/components/ui/PageHeader'
import { SearchBox } from '@/components/ui/SearchBox'
import { Tabs } from '@/components/ui/Tabs'
import { useAsync, useDebounce } from '@/hooks/common'
import { searchProfiles, suggestedProfiles, trendingTags } from '@/services/profiles'

type Tab = 'all' | 'people' | 'posts' | 'communities'

/** Safe Deal and iConnecto AI are not pinned in Messages any more. Typing a matching word in search brings them up. */
const TOOLS = [
  { to: '/deals', label: 'Safe Deal', hint: 'Make a deal with an iConnecto admin as mediator', words: ['safe deal', 'deal', 'safe', 'mediator', 'escrow'], icon: <Handshake size={24} /> },
  { to: '/ai', label: 'iConnecto AI', hint: 'Ask me anything. Free.', words: ['iconnecto ai', 'ai', 'assistant', 'chatbot', 'ask'], icon: <Sparkles size={24} /> },
]
function ToolShortcuts({ q }: { q: string }) {
  const t = q.trim().toLowerCase()
  if (t.length < 2) return null
  const hits = TOOLS.filter((x) => x.words.some((w) => w.startsWith(t) || w === t.replace(/s$/, '')) || x.label.toLowerCase().includes(t))
  if (hits.length === 0) return null
  return (
    <div className="glass" role="list" aria-label="Tools">
      {hits.map((x) => (
        <Link key={x.to} to={x.to} role="listitem" className="list-row list-row--link" aria-label={x.label}>
          <span className="ai-row__avatar" aria-hidden>{x.icon}</span>
          <div className="grow" style={{ minWidth: 0 }}>
            <strong className="truncate">{x.label}</strong>
            <span className="small muted" style={{ display: 'block' }}>{x.hint}</span>
          </div>
        </Link>
      ))}
    </div>
  )
}

export default function DiscoverPage() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const rawTab = params.get('tab')
  const tab: Tab = rawTab === 'posts' || rawTab === 'communities' || rawTab === 'people' ? rawTab : 'all'
  const dq = useDebounce(q, 350)
  const trending = useAsync(() => trendingTags(10), [], 'trending-tags')
  const searching = dq.trim().length >= 2
  const [recent, setRecent] = useState(getSearchHistory)
  useEffect(() => {
    if (!searching) return
    const t = window.setTimeout(() => { addSearch(dq); setRecent(getSearchHistory()) }, 1200)
    return () => window.clearTimeout(t)
  }, [dq, searching])

  // Keep the URL in step with the (debounced) query so Back returns to the same search. Skip when already equal,
  // which also prevents a navigation loop.
  useEffect(() => {
    if ((params.get('q') ?? '') === dq) return
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (dq) next.set('q', dq)
        else next.delete('q')
        return next
      },
      { replace: true },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq])

  const setTab = (next: Tab) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (next === 'all') p.delete('tab')
        else p.set('tab', next)
        return p
      },
      { replace: true },
    )

  const topPeoplePage = useCallback(
    async (cursor: string | null): Promise<Page<ProfileLite>> => {
      const r = searching ? await searchProfiles(dq, cursor) : { items: await suggestedProfiles(me.id, 12), nextCursor: null }
      return { items: r.items.slice(0, 5), nextCursor: null }
    },
    [searching, dq, me.id],
  )

  const peoplePage = useCallback(
    async (cursor: string | null): Promise<Page<ProfileLite>> => {
      if (searching) return searchProfiles(dq, cursor)
      return { items: await suggestedProfiles(me.id, 12), nextCursor: null }
    },
    [searching, dq, me.id],
  )

  return (
    <>
      <PageHeader title="Explore" />
      <div className="stack">
        <SearchBox
          label="Search people, posts and communities"
          placeholder="Search"
          value={q}
          onChange={setQ}
        />
        <ToolShortcuts q={q} />
        {!q && trending.data?.length ? (
          <div className="col">
            <strong>Trending #</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {trending.data.map((t) => (
                <button key={t.tag} type="button" className="chip" onClick={() => { setQ('#' + t.tag); setTab('posts') }}>#{t.tag} · {t.uses}</button>
              ))}
            </div>
          </div>
        ) : null}
        {!q ? <ReelStrip /> : null}
        {!q && recent.length ? (
          <div className="col">
            <div className="row">
              <strong className="grow">Recent searches</strong>
              <button type="button" className="link-btn" onClick={() => { clearSearchHistory(); setRecent([]) }}>Clear</button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {recent.slice(0, 8).map((r) => (
                <span key={r} className="chip" style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                  <button type="button" className="link-btn" style={{ color: 'inherit', fontWeight: 500 }} onClick={() => setQ(r)}>{r}</button>
                  <button type="button" className="link-btn" style={{ color: 'inherit' }} aria-label={`Remove ${r}`} onClick={() => { removeSearch(r); setRecent(getSearchHistory()) }}>✕</button>
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <Tabs
          label="Discover sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'all', label: 'All' },
            { value: 'people', label: 'People' },
            { value: 'posts', label: 'Posts' },
            { value: 'communities', label: 'Communities' },
          ]}
        />

        {tab === 'all' ? (
          <>
            <div className="row">
              <h2 className="section-title grow">{searching ? 'People' : 'Suggested for you'}</h2>
              <button type="button" className="btn btn--ghost" onClick={() => setTab('people')}>See all</button>
            </div>
            <UserList
              fetchPage={topPeoplePage}
              empty={{
                icon: <Users size={28} />,
                title: searching ? 'No people found' : 'No suggestions yet',
                body: searching ? 'Check the spelling or try a different name.' : 'Invite friends to join, or search for someone by name.',
              }}
            />
            <div className="row">
              <h2 className="section-title grow">Communities</h2>
              <button type="button" className="btn btn--ghost" onClick={() => setTab('communities')}>See all</button>
            </div>
            <CommunityList query={dq} limit={4} />
            <h2 className="section-title">Posts</h2>
            <PostFeed
              source={searching ? { kind: 'search', query: dq } : { kind: 'discover' }}
              empty={{
                icon: <Sparkles size={28} />,
                title: searching ? 'No posts found' : 'Nothing to discover yet',
                body: searching ? 'Try different words.' : 'New posts from the community will show up here.',
              }}
            />
          </>
        ) : null}

        {tab === 'people' ? (
          <>
            {!searching ? <h2 className="section-title">Suggested for you</h2> : null}
            <UserList
              fetchPage={peoplePage}
              empty={{
                icon: <Users size={28} />,
                title: searching ? 'No people found' : 'No suggestions yet',
                body: searching ? 'Check the spelling or try a different name.' : 'Invite friends to join, or search for someone by name.',
              }}
            />
          </>
        ) : null}

        {tab === 'posts' ? (
          <PostFeed
            source={searching ? { kind: 'search', query: dq } : { kind: 'discover' }}
            empty={{
              icon: <Sparkles size={28} />,
              title: searching ? 'No posts found' : 'Nothing to discover yet',
              body: searching ? 'Try different words.' : 'New posts from the community will show up here.',
            }}
          />
        ) : null}

        {tab === 'communities' ? (
          <CommunityList
            query={dq}
            emptyAction={<Link to="/communities/new" className="btn btn--primary"><Plus size={16} aria-hidden /> Create a community</Link>}
          />
        ) : null}
      </div>
    </>
  )
}
