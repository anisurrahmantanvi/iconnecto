import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { GlassPanel } from '@/components/ui/GlassPanel'
import { PageHeader } from '@/components/ui/PageHeader'
import { EmptyState, ErrorState, Spinner } from '@/components/ui/Feedback'
import { AttBubble } from '@/components/chat/AttBubble'
import { useAsync } from '@/hooks/common'
import { parseAtt, type Att } from '@/lib/attach'
import { supabase } from '@/lib/supabase'

const TABS = [
  { id: 'image', label: 'Photos', like: '::att::{"k":"image"%' },
  { id: 'file', label: 'Files', like: '::att::{"k":"file"%' },
  { id: 'audio', label: 'Audio', like: '::att::{"k":"%audio"%' },
  { id: 'loc', label: 'Places', like: '::att::{"k":"loc"%' },
] as const

/** Everything shared in one chat, by kind (newest 100 of each). */
export default function ChatMediaPage() {
  const { chatId = '' } = useParams()
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('image')
  const like = TABS.find((t) => t.id === tab)!.like
  const res = useAsync(async () => {
    const { data, error } = await supabase.from('messages').select('id, content').eq('chat_id', chatId).like('content', like).order('created_at', { ascending: false }).limit(100)
    if (error) throw new Error(error.message)
    return (data ?? []).map((m) => ({ id: m.id as string, att: parseAtt(m.content as string).att })).filter((x): x is { id: string; att: Att } => !!x.att)
  }, [chatId, like])
  return (
    <>
      <PageHeader title="Media" back={`/messages/${chatId}`} />
      <div className="chip-row" role="group" aria-label="Kind">
        {TABS.map((t) => <button key={t.id} type="button" className="chip" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      <div className="stack" style={{ marginTop: 12 }}>
        {res.loading ? <Spinner label="Loading" /> : null}
        {res.error ? <ErrorState message={res.error} onRetry={res.reload} /> : null}
        {res.data && !res.data.length ? <EmptyState title="Nothing here yet" /> : null}
        {res.data?.map((x) => <GlassPanel key={x.id} padded><AttBubble att={x.att} messageId={x.id} /></GlassPanel>)}
      </div>
    </>
  )
}
