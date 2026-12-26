// turn-credentials: gives a signed-in person short-lived TURN relay credentials so calls connect on strict networks.
// The relay account's keys live only in this function's secrets (Supabase > Edge Functions > Secrets), never in the app:
//   CF_TURN_KEY_ID  +  CF_TURN_API_TOKEN   (Cloudflare Realtime TURN; credentials are made fresh and valid for 1 hour)
// With no secrets set, only the public STUN server is returned and calls still work on friendly networks.
// Abuse guard: credentials are only given to someone who is in a call that started in the last 15 minutes.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const STUN = { urls: 'stun:stun.l.google.com:19302' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'method' })

  const who = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: u } = await who.auth.getUser()
  const me = u?.user?.id
  if (!me) return json(401, { error: 'auth' })

  // Row level security shows a person only their own calls, so this proves they are really calling.
  const since = new Date(Date.now() - 15 * 60_000).toISOString()
  const { count, error } = await who.from('call_sessions').select('id', { count: 'exact', head: true }).gt('created_at', since)
  if (error || (count ?? 0) === 0) return json(200, { iceServers: [STUN], relay: false })

  const keyId = Deno.env.get('CF_TURN_KEY_ID')
  const token = Deno.env.get('CF_TURN_API_TOKEN')
  if (keyId && token) {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 3600 }),
        signal: AbortSignal.timeout(5000),
      })
      if (r.ok) {
        const d = await r.json() as { iceServers?: unknown }
        const list = Array.isArray(d.iceServers) ? d.iceServers : d.iceServers ? [d.iceServers] : []
        if (list.length) return json(200, { iceServers: list, relay: true })
      } else {
        console.error('turn-credentials: Cloudflare answered', r.status)
      }
    } catch (e) {
      console.error('turn-credentials: Cloudflare request failed', e instanceof Error ? e.message : String(e))
    }
  }
  return json(200, { iceServers: [STUN], relay: false })
})
