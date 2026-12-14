// ai-transcribe: voice input for the AI chat. Turns a short recording into text; the text then goes through the normal chat.
//   POST JSON  { ping: true }                       -> { enabled: boolean, speech: boolean }   (voice input / spoken answers switched on?)
//                                                      also used to wake the function up while the user is still talking
//   POST form  audio=<file>, lang=he|en, seconds=n  -> { text, ms }
// Security: same gate as the chat (signed in + AI assistant right). The recording is passed straight to the speech provider
// and is never stored. Which model transcribes is chosen on the AI settings page (role "voice"); keys are Supabase secrets.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { pickCandidates } from '../_shared/ai/call.ts'
import { AiError, type ModelRow, type ProviderRow } from '../_shared/ai/types.ts'
import { langCode, MAX_AUDIO_BYTES, transcribeCost, transcribeWith } from '../_shared/ai/transcribe.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const userDb = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  // Sign-in check, access check and settings are read at the same time (saves a few hundred ms); nothing is used before both checks pass.
  const [{ data: u, error: uErr }, { data: access, error: accErr }, pq, mq] = await Promise.all([
    userDb.auth.getUser(),
    userDb.rpc('ai_my_access'),
    admin.from('ai_providers').select('id, label, kind, base_url, key_secret_name, data_in_china, enabled'),
    admin.from('ai_models').select('*').in('role', ['voice', 'speech']),
  ])
  if (uErr || !u.user) return json({ error: 'not signed in' }, 401)
  if (accErr) return json({ error: accErr.message }, 500)
  if (!access) return json({ error: 'You do not have access to the AI assistant.' }, 403)
  if (pq.error || mq.error) return json({ error: 'AI settings could not be read' }, 500)
  // Only models whose provider is on AND whose key secret exists count as available.
  const avail = (role: 'voice' | 'speech') =>
    pickCandidates(pq.data as ProviderRow[], mq.data as ModelRow[], role).filter(c => !!Deno.env.get(c.provider.key_secret_name))
  const cands = avail('voice')
  const enabled = cands.length > 0

  const isForm = (req.headers.get('content-type') ?? '').includes('multipart/form-data')
  if (!isForm) {
    let b: { ping?: boolean } = {}
    try { b = await req.json() } catch { /* empty */ }
    if (b.ping) return json({ enabled, speech: avail('speech').length > 0 })
    return json({ error: 'audio missing' }, 400)
  }
  if (!enabled) return json({ error: 'Voice transcription is not switched on.', disabled: true }, 409)

  const form = await req.formData()
  const audio = form.get('audio')
  if (!(audio instanceof File) || audio.size === 0) return json({ error: 'audio missing' }, 400)
  if (audio.size > MAX_AUDIO_BYTES) return json({ error: 'Recording too long.' }, 413)
  const bytes = new Uint8Array(await audio.arrayBuffer())
  const lang = langCode(form.get('lang'))

  // Default voice model first; if it fails, the next switched-on one (same idea as the chat models).
  let lastError = 'no voice model answered'
  for (const c of cands) {
    const t0 = Date.now()
    try {
      const r = await transcribeWith(c, { bytes, mime: audio.type || 'audio/webm' }, lang, form.get('seconds'), { fetch: (x, i) => fetch(x, i), getKey: n => Deno.env.get(n) })
      await admin.from('ai_usage').insert({
        user_id: u.user.id, purpose: 'transcribe', role: 'voice', provider_id: c.provider.id, model: c.model.model,
        tokens_in: 0, tokens_out: 0, cost_usd: transcribeCost(c.model, r.seconds), ok: true, error: null, ms: Date.now() - t0,
      })
      return json({ text: r.text, ms: Date.now() - t0 })
    } catch (e) {
      lastError = e instanceof AiError ? e.message : String(e)
      await admin.from('ai_usage').insert({
        user_id: u.user.id, purpose: 'transcribe', role: 'voice', provider_id: c.provider.id, model: c.model.model,
        tokens_in: 0, tokens_out: 0, cost_usd: 0, ok: false, error: lastError.slice(0, 300), ms: Date.now() - t0,
      })
    }
  }
  return json({ error: `Voice transcription failed: ${lastError}` }, 502)
})
