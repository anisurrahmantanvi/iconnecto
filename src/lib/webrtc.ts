import { loadIceServers } from './ice'
import type { CallType } from '@/types/db'
import { cleanMicrophone, tuneOpus, type CleanMic } from './callAudio'

export type EngineState = 'idle' | 'getting-media' | 'connecting' | 'connected' | 'failed' | 'closed'

export type MediaError = 'permission-denied' | 'no-device' | 'unsupported' | 'unknown'

export interface EngineHandlers {
  onLocalStream: (s: MediaStream) => void
  onRemoteStream: (s: MediaStream) => void
  onState: (s: EngineState) => void
  /** Called for each locally generated signal; the caller sends it over Supabase. */
  onSignal: (kind: 'offer' | 'answer' | 'ice', payload: Record<string, unknown>) => void
}

export function classifyMediaError(e: unknown): MediaError {
  const name = (e as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'permission-denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-device'
  if (!navigator.mediaDevices) return 'unsupported'
  return 'unknown'
}

/**
 * Thin wrapper around RTCPeerConnection. It only reports "connected" when the browser's
 * ICE/connection state says media can flow; it never fakes a successful call.
 */
export class CallEngine {
  private pc: RTCPeerConnection | null = null
  private local: MediaStream | null = null
  private pendingIce: RTCIceCandidateInit[] = []
  private remoteDescSet = false
  private closed = false
  private clean: CleanMic | null = null
  private sending: MediaStream | null = null

  constructor(private readonly type: CallType, private readonly h: EngineHandlers) {}

  async start(role: 'caller' | 'callee'): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      throw Object.assign(new Error('Calling is not supported in this browser.'), { name: 'NotSupported' })
    }
    this.h.onState('getting-media')
    const icePromise = loadIceServers() // fetched while the microphone permission is handled
    this.local = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: this.type === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    })
    if (this.closed) {
      this.local.getTracks().forEach((t) => t.stop())
      return
    }
    this.h.onLocalStream(this.local)

    const pc = new RTCPeerConnection({ iceServers: await icePromise })
    this.pc = pc
    // What we send: the cleaned microphone (if it could be set up) plus the camera. What you see of yourself stays the plain stream.
    this.clean = await cleanMicrophone(this.local)
    if (this.closed) { this.close(); return }
    this.sending = new MediaStream([...(this.clean ? [this.clean.track] : this.local.getAudioTracks()), ...this.local.getVideoTracks()])
    this.sending.getTracks().forEach((t) => pc.addTrack(t, this.sending as MediaStream))

    const remote = new MediaStream()
    pc.ontrack = (ev) => {
      ev.streams[0]?.getTracks().forEach((t) => remote.addTrack(t))
      if (!ev.streams[0]) remote.addTrack(ev.track)
      this.h.onRemoteStream(remote)
    }
    pc.onicecandidate = (ev) => {
      if (ev.candidate) this.h.onSignal('ice', ev.candidate.toJSON() as Record<string, unknown>)
    }
    pc.onconnectionstatechange = () => {
      switch (pc.connectionState) {
        case 'connected': this.h.onState('connected'); break
        case 'connecting': this.h.onState('connecting'); break
        case 'failed': this.h.onState('failed'); break
        case 'closed': this.h.onState('closed'); break
        default: break
      }
    }
    this.h.onState('connecting')

    if (role === 'caller') {
      const offer = await pc.createOffer()
      const tuned = { type: offer.type, sdp: tuneOpus(offer.sdp) } as RTCSessionDescriptionInit
      await pc.setLocalDescription(tuned).catch(() => pc.setLocalDescription(offer))
      this.h.onSignal('offer', { type: tuned.type, sdp: pc.localDescription?.sdp ?? offer.sdp })
    }
  }

  async handleSignal(kind: 'offer' | 'answer' | 'ice', payload: Record<string, unknown>): Promise<void> {
    const pc = this.pc
    if (!pc || this.closed) return
    if (kind === 'offer') {
      await pc.setRemoteDescription(payload as unknown as RTCSessionDescriptionInit)
      this.remoteDescSet = true
      const answer = await pc.createAnswer()
      const tuned = { type: answer.type, sdp: tuneOpus(answer.sdp) } as RTCSessionDescriptionInit
      await pc.setLocalDescription(tuned).catch(() => pc.setLocalDescription(answer))
      this.h.onSignal('answer', { type: answer.type, sdp: pc.localDescription?.sdp ?? answer.sdp })
      await this.flushIce()
    } else if (kind === 'answer') {
      if (pc.signalingState !== 'have-local-offer') return
      await pc.setRemoteDescription(payload as unknown as RTCSessionDescriptionInit)
      this.remoteDescSet = true
      await this.flushIce()
    } else if (kind === 'ice') {
      const cand = payload as unknown as RTCIceCandidateInit
      if (this.remoteDescSet) await pc.addIceCandidate(cand).catch(() => undefined)
      else this.pendingIce.push(cand)
    }
  }

  private async flushIce(): Promise<void> {
    const pc = this.pc
    if (!pc) return
    const queued = this.pendingIce.splice(0)
    for (const c of queued) await pc.addIceCandidate(c).catch(() => undefined)
  }

  setMuted(muted: boolean): void {
    this.sending?.getAudioTracks().forEach((t) => (t.enabled = !muted))
    this.local?.getAudioTracks().forEach((t) => (t.enabled = !muted))
  }

  setCameraOff(off: boolean): void {
    this.local?.getVideoTracks().forEach((t) => (t.enabled = !off))
  }

  close(): void {
    this.closed = true
    this.local?.getTracks().forEach((t) => t.stop())
    this.clean?.close()
    this.clean = null
    this.sending = null
    this.pc?.close()
    this.pc = null
    this.local = null
    this.h.onState('closed')
  }
}
