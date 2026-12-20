import { previewOf } from '@/lib/attach'
import { longPress } from '@/hooks/ui'
import { clearChat, listClearedMap } from '@/services/chat'
import { hideDeal } from '@/services/deals'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/supabase'
import { PeerBadge } from '@/components/ui/PeerBadge'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MessageCircle, Plus, Settings, Handshake } from 'lucide-react'
import { useMe } from '@/app/AuthProvider'
import { NewChatDialog } from '@/components/chat/NewChatDialog'
import { PresenceAvatar } from '@/components/ui/PresenceAvatar'
import { Button, IconButton } from '@/components/ui/Button'
import { RichText } from '@/components/ui/Emoji'
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/Feedback'
import { PageHeader } from '@/components/ui/PageHeader'
import { useAsync } from '@/hooks/common'
import { usePresence } from '@/hooks/presence'
import { describePresence } from '@/lib/presence'
import { timeAgo } from '@/lib/format'
import { listChats, listMessageRequestIds, subscribeAnyMessage } from '@/services/chat'
import { listDealInbox, subscribeAnyDealMessage } from '@/services/deals'
import { listArchivedIds } from '@/services/chatPrefs'

export default function InboxPage() {
  const me = useMe()
  const { data: all, loading, error, reload } = useAsync(listChats, [], `chats:${me.id}`)
  const { data: dealItems, reload: reloadDeals } = useAsync(() => listDealInbox(me.id), [me.id], `dealinbox:${me.id}`)
  const { data: reqIds } = useAsync(listMessageRequestIds, [all])
  const { data: archivedIds } = useAsync(listArchivedIds, [all])
  const { data: cleared, reload: reloadCleared } = useAsync(listClearedMap, [all])
  const toast = useToast()
  const [delChat, setDelChat] = useState<{ id: string; name: string } | null>(null)
  const [delDeal, setDelDeal] = useState<{ id: string; title: string; closed: boolean } | null>(null)
  const archivedSet = new Set(archivedIds ?? [])
  const [params] = useSearchParams()
  const showRequests = params.get('requests') === '1'
  const reqSet = new Set(reqIds ?? [])
  const requestCount = (all ?? []).filter((c) => reqSet.has(c.chat_id) && !archivedSet.has(c.chat_id)).length
  const isCleared = (c: { chat_id: string; last_message_at: string | null }) => !!cleared?.[c.chat_id] && (!c.last_message_at || c.last_message_at <= cleared[c.chat_id])
  const data = all ? all.filter((c) => !archivedSet.has(c.chat_id) && !isCleared(c) && reqSet.has(c.chat_id) === showRequests) : all
  const [composing, setComposing] = useState(false)
  const presenceMap = usePresence((data ?? []).map((c) => c.other_id))
  const timer = useRef<number | null>(null)

  // Refresh when a message arrives. Bursts are coalesced so a busy chat doesn't cause a query per message.
  useEffect(() => {
    const off = subscribeAnyMessage(me.id, () => {
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(reload, 500)
    })
    return () => {
      off()
      if (timer.current) window.clearTimeout(timer.current)
    }
    // `reload` is recreated every render; the subscription only needs the latest call, not a resubscribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id])

  const dealTimer = useRef<number | null>(null)
  useEffect(() => {
    const off = subscribeAnyDealMessage(() => {
      if (dealTimer.current) window.clearTimeout(dealTimer.current)
      dealTimer.current = window.setTimeout(reloadDeals, 500)
    })
    return () => {
      off()
      if (dealTimer.current) window.clearTimeout(dealTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id])

  return (
    <>
      <PageHeader
        title={showRequests ? 'Message requests' : 'Messages'}
        back={showRequests ? '/messages' : '/'}
        actions={
          <span className="page-header__actions">
            <Link to="/message-settings" className="icon-btn" aria-label="Message settings"><Settings size={22} /></Link>
            <IconButton label="New message" onClick={() => setComposing(true)}><Plus size={22} /></IconButton>
          </span>
        }
      />

      {!showRequests && requestCount > 0 ? (
        <Link to="/messages?requests=1" className="list-row list-row--link glass">
          <strong className="grow">Message requests</strong>
          <span className="count-pill">{requestCount}</span>
        </Link>
      ) : null}

      {!showRequests && dealItems && dealItems.length ? (
        <div className="glass" role="list" aria-label="Safe Deals">
          {dealItems.map((d) => (
            <Link key={d.id} to={`/deals/${d.id}`} role="listitem" className={`list-row list-row--link ${d.unread > 0 ? 'list-row--unread' : ''}`} {...longPress(() => setDelDeal({ id: d.id, title: d.title, closed: d.status === 'closed' }))}>
              <span className="ai-row__avatar" aria-hidden><Handshake size={24} /></span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row"><strong className="truncate">{d.title}</strong><span className="ai-row__tag">Deal</span><span className="grow" /><span className="small faint">{timeAgo(d.at)}</span></div>
                <div className="row">
                  <span className="small muted chat-preview grow">{d.status === 'closed' ? 'Closed · ' : ''}{d.last.replace(/@([A-Za-z0-9_.]+)/g, '$1')}</span>
                  {d.unread > 0 ? <span className="count-pill" aria-hidden>{d.unread > 99 ? '99+' : d.unread}</span> : null}
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : null}

      {loading && !data ? (
        <ListSkeleton />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data || !data.length ? (
        <EmptyState
          icon={<MessageCircle size={28} />}
          title="No conversations yet"
          body="Message a friend to get started. Conversations are private between you and them."
          action={<Button variant="primary" onClick={() => setComposing(true)}>New message</Button>}
        />
      ) : (
        <div className="glass" role="list" aria-label="Conversations">
          {data.map((c) => {
            const name = c.other_display_name || c.other_username
            return (
              <Link
                key={c.chat_id}
                to={`/messages/${c.chat_id}`}
                role="listitem"
                className={`list-row list-row--link ${c.unread_count > 0 ? 'list-row--unread' : ''}`}
                aria-label={`${name}${c.unread_count ? `, ${c.unread_count} unread` : ''}`}
                {...longPress(() => setDelChat({ id: c.chat_id, name }))}
              >
                <PresenceAvatar online={!!describePresence(presenceMap.get(c.other_id))?.online} src={c.other_avatar_url} name={name} size="lg" />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row">
                    <strong className="truncate">{name}</strong><PeerBadge userId={c.other_id} />
                    <span className="grow" />
                    <span className="small faint">{timeAgo(c.last_message_at)}</span>
                  </div>
                  <div className="row">
                    <span className="small muted chat-preview grow">
                      {c.last_message_preview ? <RichText text={previewOf(c.last_message_preview)} plain /> : 'Say hello 👋'}
                    </span>
                    {c.unread_count > 0 ? (
                      <span className="count-pill" aria-hidden>{c.unread_count > 99 ? '99+' : c.unread_count}</span>
                    ) : null}
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={delChat !== null}
        title="Delete this chat?"
        message={`The conversation with ${delChat?.name ?? ''} disappears from your phone only. They keep their copy. If they message you again, new messages will show up.`}
        confirmLabel="Delete chat"
        danger
        onClose={() => setDelChat(null)}
        onConfirm={async () => { if (!delChat) return; await clearChat(delChat.id).catch((e) => { toast.error(errorMessage(e)); throw e }); reloadCleared() }}
      />
      <ConfirmDialog
        open={delDeal !== null}
        title={delDeal?.closed ? 'Remove this deal from your list?' : 'Deal is still open'}
        message={delDeal?.closed ? 'The deal record stays safe; it is only hidden from your list.' : 'An open deal can not be removed. Ask the admin to close it first (type @admin in the deal chat).'}
        confirmLabel={delDeal?.closed ? 'Remove' : 'OK'}
        danger={!!delDeal?.closed}
        onClose={() => setDelDeal(null)}
        onConfirm={async () => { if (!delDeal?.closed) return; await hideDeal(delDeal.id).catch((e) => { toast.error(errorMessage(e)); throw e }); reloadDeals() }}
      />
      <NewChatDialog open={composing} onClose={() => setComposing(false)} />
    </>
  )
}
