import { supabase } from '@/lib/supabase'
import { getIceServers } from './env'

/**
 * Servers WebRTC uses to find a route between two phones.
 * The static list (public STUN) is always the fallback. When the project's "turn-credentials" function has a relay set up,
 * short-lived relay credentials are fetched here so calls also connect on strict networks.
 * No relay key is ever stored in the app. If the fetch fails or is slow, the call simply goes on with the static list.
 */
let cache: { at: number; servers: RTCIceServer[] } | null = null

export async function loadIceServers(): Promise<RTCIceServer[]> {
  if (cache && Date.now() - cache.at < 20 * 60_000) return cache.servers
  try {
    const call = supabase.functions.invoke('turn-credentials', { body: {} })
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))
    const res = await Promise.race([call, timeout])
    const list = (res && !res.error ? (res.data as { iceServers?: RTCIceServer[]; relay?: boolean } | null) : null)
    if (list && Array.isArray(list.iceServers) && list.iceServers.length > 0) {
      // Only keep the answer for a while when it really holds a relay; a STUN-only answer is asked again next call.
      if (list.relay) cache = { at: Date.now(), servers: list.iceServers }
      return list.iceServers
    }
  } catch {
    // fall through to the static list
  }
  return getIceServers()
}
