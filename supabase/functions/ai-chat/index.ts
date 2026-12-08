// iConnecto AI: a chat assistant powered by Google Gemini (free tier).
//
// Deployed WITH JWT verification: only signed-in iConnecto users can call it.
// Secrets (Supabase > Edge Functions > Secrets), never in the app or in git:
//   GEMINI_API_KEY   created in Google AI Studio (https://aistudio.google.com/apikey)
//   GEMINI_MODEL     optional, default gemini-2.5-flash
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase to every function.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const DAILY_LIMIT = 40
const MAX_MESSAGES = 24
const MAX_CHARS = 2000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const SYSTEM = `You are "iConnecto AI", the friendly assistant inside the iConnecto social app.
Reply in the same language the user writes (Bangla, Banglish or English). Be short, clear and kind.
Help with everyday questions, writing, learning and ideas. For medical, legal or money questions give general information and suggest a professional.
Never help with anything that harms people, sexual content involving minors, or creating weapons or malware. Do not ask for passwords or personal secrets.
The earlier messages of this same chat are included in every request: use them for context and follow-ups, and never say you cannot see earlier messages of this chat. You do not remember other chats or chats the user has cleared.
When useful, give a clear structure in Markdown: short headings, bullet or numbered lists, tables, and code blocks for code or templates. For plans, outlines, forms, schedules and comparisons, build the full structure the user asks for. Keep simple answers short and plain.
When the user asks to design or structure something visual (an app screen, page, form, poster, card layout, wireframe), reply with one short line and then ONE complete self-contained HTML document in an \`\`\`html code block. Rules for that HTML: inline <style> only; no JavaScript; no external files, fonts or images (use emoji, CSS shapes and gradients instead); mobile first (max-width 480px centred, viewport meta); clean modern look with rounded cards, soft shadows and good spacing; real sample text in the user's language. Never put anything else inside the code block.
If the user asks you to create, draw or edit a picture, tell them to tap the palette button next to the message box (the picture studio) and describe it there. Faces in photos can never be changed or swapped.
The user can attach a photo. When one is attached, look at it carefully: describe it, read any text in it, and answer questions about it. If no photo is attached, never claim you can see one.
You cannot see the user's account, posts or messages, and you cannot take actions in the app.`

interface Img { mime: string; data: string }
interface Msg { role: 'user' | 'assistant'; text: string; img?: Img }

/** Gemini wants turns to start with the user and alternate: drop a leading assistant turn, merge same-role neighbours. */
function normalise(msgs: Msg[]): Msg[] {
  const out: Msg[] = []
  for (const m of msgs) {
    const last = out[out.length - 1]
    if (last && last.role === m.role) last.text += '\n' + m.text
    else out.push({ ...m })
  }
  while (out.length && out[0].role !== 'user') out.shift()
  return out
}

/** Thinking makes answers several seconds slower; chat does not need it. Field names differ by model family. */
function noThinking(model: string): Record<string, unknown> {
  return /gemini-2\.5/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : { thinkingConfig: { thinkingLevel: 'minimal' } }
}

async function gemini(model: string, key: string, msgs: Msg[], who = '', voice = false, fast = true): Promise<Response> {
  return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM + (who ? '\nThe user name is ' + who + '.' : '') + (voice ? '\nThe user is TALKING to you by voice and your answer will be read aloud: reply in 1 to 4 short natural spoken sentences, no Markdown, no lists, no symbols, no code, no emoji.' : '') }] },
      contents: msgs.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [...(m.img ? [{ inlineData: { mimeType: m.img.mime, data: m.img.data } }] : []), { text: m.text }] })),
      generationConfig: { maxOutputTokens: voice ? 500 : 6000, temperature: 0.7, ...(fast ? noThinking(model) : {}) },
    }),
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'method' })

  const url = Deno.env.get('SUPABASE_URL')!
  const authed = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: u } = await authed.auth.getUser()
  if (!u.user) return json(401, { error: 'auth' })

  const key = Deno.env.get('GEMINI_API_KEY')
  if (!key) return json(503, { error: 'not_configured' })

  let msgs: Msg[]
  let voiceMode = false
  try {
    const body = await req.json() as { messages?: unknown; image?: unknown; voice?: unknown }
    voiceMode = body.voice === true
    if (!Array.isArray(body.messages)) throw new Error('bad')
    msgs = body.messages.slice(-MAX_MESSAGES).map((m) => {
      const r = m as { role?: unknown; text?: unknown }
      if ((r.role !== 'user' && r.role !== 'assistant') || typeof r.text !== 'string') throw new Error('bad')
      return { role: r.role, text: r.text.slice(0, MAX_CHARS) } as Msg
    })
    const im = body.image as { mime?: unknown; data?: unknown } | undefined
    let img: Img | undefined
    if (im) {
      if (typeof im.mime !== 'string' || !/^image\/(jpeg|png|webp)$/.test(im.mime) || typeof im.data !== 'string' || im.data.length > 5_000_000 || !/^[A-Za-z0-9+/=]+$/.test(im.data)) throw new Error('bad')
      img = { mime: im.mime, data: im.data }
    }
    msgs = normalise(msgs)
    const lastMsg = msgs[msgs.length - 1]
    if (lastMsg && lastMsg.role === 'user' && img) { lastMsg.img = img; if (!lastMsg.text.trim() || lastMsg.text.trim() === '📷') lastMsg.text = 'Describe this photo and tell me what is in it.' }
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user' || !msgs[msgs.length - 1].text.trim()) throw new Error('bad')
  } catch {
    return json(400, { error: 'bad_request' })
  }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: ok, error: qerr } = await admin.rpc('ai_take_quota', { p_user: u.user.id, p_limit: DAILY_LIMIT })
  if (qerr) return json(500, { error: 'quota' })
  if (ok !== true) return json(429, { error: 'limit', limit: DAILY_LIMIT })

  const { data: prof } = await admin.from('profiles').select('display_name, username').eq('id', u.user.id).maybeSingle()
  const who = String(prof?.display_name || prof?.username || '').slice(0, 40)

  // Google retires/overloads models often. Try the configured one, then newer Flash(-Lite) names, retrying briefly on 503/429.
  const wanted = Deno.env.get('GEMINI_MODEL')
  const candidates = [...new Set([wanted, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash-lite'].filter(Boolean) as string[])]
  let res: Response | null = null
  for (const model of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await gemini(model, key, msgs, who, voiceMode, true)
      if (res.status === 400) {
        // This model may not accept the "no thinking" setting: ask again without it before giving up on the model.
        console.error('gemini 400 with fast mode', model, (await res.text()).slice(0, 160))
        res = await gemini(model, key, msgs, who, voiceMode, false)
      }
      if (res.ok) break
      const st = res.status
      console.error('gemini', model, st, (await res.text()).slice(0, 200))
      if (st !== 503 && st !== 429) break // 404 / 400 / 403: this model will not work, try the next one
      await new Promise((r) => setTimeout(r, 800))
    }
    if (res?.ok) break
  }
  if (!res) return json(502, { error: 'upstream' })
  if (!res.ok) {
    console.error('gemini final', res.status, (await res.text()).slice(0, 300))
    return json(res.status === 429 || res.status === 503 ? 429 : 502, { error: res.status === 429 || res.status === 503 ? 'busy' : 'upstream', status: res.status })
  }

  const data = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } }
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim()
  if (!text) return json(200, { reply: data.promptFeedback?.blockReason ? 'দুঃখিত, এই প্রশ্নের উত্তর আমি দিতে পারব না।' : 'দুঃখিত, উত্তর তৈরি করতে পারলাম না। আবার চেষ্টা করুন।' })
  return json(200, { reply: text })
})
