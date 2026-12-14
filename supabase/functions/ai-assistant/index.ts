// ai-assistant: the dashboard's data chat.
//   POST { message: string, conversation_id?: uuid, deep?: boolean, companies?: string[], talk?: boolean, lang?: 'he'|'en' }
//   -> { conversation_id, message: { id, content, meta }, spoken?, audio?, audio_mime? }   (or { error } with a status code)
//   talk = talk mode: a short spoken-style answer, plus the answer as speech (base64 mp3) when a 'speech' model is switched on.
//   If no speech model answers, 'spoken' (plain text) is still returned and the phone reads it with its own voice.
// Security: the caller's own login decides what data is read. All data look-ups go through database functions called with
// the caller's token (see _shared/ai/tools.ts); this function never reads business tables itself. The service key is
// used only for AI settings, limits, usage and conversation storage.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { pickCandidates } from '../_shared/ai/call.ts'
import { runChat } from '../_shared/ai/chat.ts'
import { AiError, type ModelRow, type ProviderRow } from '../_shared/ai/types.ts'
import { resolveScope } from '../_shared/ai/tools.ts'
import { pickExamples, type AiExample } from '../_shared/ai/examples.ts'
import { speakable, speakWith, speechCost, toBase64 } from '../_shared/ai/speech.ts'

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
  const auth = req.headers.get('Authorization') ?? ''
  const userDb = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: u, error: uErr } = await userDb.auth.getUser()
  if (uErr || !u.user) return json({ error: 'not signed in' }, 401)
  const userId = u.user.id

  // The gate: super admin, or a user granted the assistant page. Null = no access. Also tells the model what the user may see.
  const { data: access, error: accErr } = await userDb.rpc('ai_my_access')
  if (accErr) return json({ error: accErr.message }, 500)
  if (!access) return json({ error: 'You do not have access to the AI assistant.' }, 403)

  let body: { message?: string; conversation_id?: string; deep?: boolean; companies?: string[]; talk?: boolean; lang?: string }
  try { body = await req.json() } catch { return json({ error: 'invalid JSON' }, 400) }
  const question = (body.message ?? '').trim()
  if (!question) return json({ error: 'empty message' }, 400)
  if (question.length > 4000) return json({ error: 'message too long (max 4000 characters)' }, 400)

  // Companies this question covers: what the user ticked, cut down to the companies they may see (a forged list cannot widen it).
  const scope = resolveScope(body.companies, (access as { companies?: unknown }).companies)
  if (!scope.length) return json({ error: 'You have no company access for the AI assistant.' }, 403)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Conversation: reuse one of the caller's own, or start a new one.
  let convId = body.conversation_id ?? null
  if (convId) {
    const { data: c } = await admin.from('ai_conversations').select('id, user_id').eq('id', convId).maybeSingle()
    if (!c || c.user_id !== userId) return json({ error: 'conversation not found' }, 404)
  } else {
    const { data: c, error } = await admin.from('ai_conversations').insert({ user_id: userId, title: question.slice(0, 60) }).select('id').single()
    if (error) return json({ error: error.message }, 500)
    convId = c.id as string
  }
  const { data: hist } = await admin.from('ai_messages').select('role, content').eq('conversation_id', convId).order('id', { ascending: false }).limit(10)
  const history = (hist ?? []).reverse().map(m => ({ role: m.role as 'user' | 'assistant', text: m.content as string }))
  await admin.from('ai_messages').insert({ conversation_id: convId, role: 'user', content: question })

  // Settings and monthly limits.
  const [pq, mq, lq] = await Promise.all([
    admin.from('ai_providers').select('id, label, kind, base_url, key_secret_name, data_in_china, enabled'),
    admin.from('ai_models').select('*'),
    admin.from('ai_limits').select('*').eq('id', true).single(),
  ])
  if (pq.error || mq.error || lq.error) return json({ error: 'AI settings could not be read' }, 500)
  const providers = pq.data as ProviderRow[]
  const models = mq.data as ModelRow[]
  const limits = lq.data as { questions_per_user_month: number; analysis_per_user_month: number; analysis_usd_per_user_month: number; total_usd_month: number }

  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()
  const [mine, allUsage, myMsgs] = await Promise.all([
    admin.from('ai_usage').select('role, cost_usd').eq('user_id', userId).gte('at', monthStart).limit(20000),
    admin.from('ai_usage').select('cost_usd').gte('at', monthStart).limit(100000),
    admin.from('ai_messages').select('meta, ai_conversations!inner(user_id)').eq('role', 'assistant').eq('ai_conversations.user_id', userId).gte('created_at', monthStart).limit(20000),
  ])
  const sum = (rows: Array<{ cost_usd: unknown }> | null) => (rows ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0)
  const questions = (myMsgs.data ?? []).length
  const analysisQs = (myMsgs.data ?? []).filter(m => (m.meta as { mode?: string } | null)?.mode === 'analysis').length
  const analysisUsd = sum((mine.data ?? []).filter(r => r.role === 'analysis'))
  const totalUsd = sum(allUsage.data)
  const wantsAnalysis = body.deep === true
  const blocked =
    questions >= limits.questions_per_user_month ? 'You have reached your monthly question limit.' :
    totalUsd >= Number(limits.total_usd_month) ? 'The monthly AI budget for everyone has been reached.' : null
  const analysisBlocked = analysisQs >= limits.analysis_per_user_month || analysisUsd >= Number(limits.analysis_usd_per_user_month)
  if (blocked) return json({ error: blocked, limit: true }, 429)
  if (wantsAnalysis && analysisBlocked) return json({ error: 'You have reached your monthly limit for deep-analysis answers. Ask without the Deep analysis button, or ask a super admin to raise the limit.', limit: true }, 429)

  const { data: gloss } = await admin.from('ai_glossary').select('term, meaning').eq('enabled', true).order('term')
  const { data: exRows } = await admin.from('ai_examples').select('question, note, tools').eq('status', 'approved').limit(500)
  const examples = pickExamples(question, (exRows ?? []) as AiExample[])
  const { data: prof } = await admin.from('user_profiles').select('name').eq('id', userId).maybeSingle()
  const talk = body.talk === true
  const t0 = Date.now()
  let out
  try {
    out = await runChat({
      question, history, deep: wantsAnalysis, today: new Date().toISOString().slice(0, 10),
      userName: (prof?.name as string | undefined) ?? 'the user', access, companies: scope, examples,
      glossary: (gloss ?? []) as Array<{ term: string; meaning: string }>,
      spoken: talk,
      // Analysis is not offered once the user's analysis limit is used, even if the router would choose it.
      candidates: role => (role === 'analysis' && analysisBlocked ? [] : pickCandidates(providers, models, role)),
      rpc: (fn, args) => userDb.rpc(fn, args) as unknown as Promise<{ data: unknown; error: { message: string } | null }>,
      deps: { fetch: (x, i) => fetch(x, i), getKey: n => Deno.env.get(n), timeoutMs: 120_000 },
    })
  } catch (e) {
    const msg = e instanceof AiError ? e.message : String(e)
    return json({ error: msg, conversation_id: convId }, e instanceof AiError && e.status === null ? 409 : 502)
  }

  const meta = {
    mode: out.mode, routedBy: out.routedBy, model: out.used?.model, provider: out.used?.provider_id, label: out.used?.label,
    companies: scope, tools: out.toolsUsed, ...(talk ? { talk: true } : {}), cost_usd: Math.round(out.costUsd * 1e6) / 1e6, ms: Date.now() - t0, note: out.note,
  }
  const { data: saved } = await admin.from('ai_messages').insert({ conversation_id: convId, role: 'assistant', content: out.answer, meta }).select('id').single()
  await admin.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId)
  if (out.calls.length) {
    await admin.from('ai_usage').insert(out.calls.map(c => ({
      user_id: userId, purpose: c.purpose, role: c.role, provider_id: c.provider_id, model: c.model,
      tokens_in: c.usage.tokensIn, tokens_out: c.usage.tokensOut, cost_usd: c.cost_usd, ok: c.ok, error: c.error ?? null,
    })))
  }
  if (!talk) return json({ conversation_id: convId, message: { id: saved?.id ?? null, content: out.answer, meta } })

  // Talk mode: turn the answer into speech with the default 'speech' model (next one if it fails). No model = phone's own voice.
  const spoken = speakable(out.answer)
  const lang = body.lang === 'he' ? 'he' : 'en'
  const speakers = pickCandidates(providers, models, 'speech').filter(c => !!Deno.env.get(c.provider.key_secret_name))
  for (const c of speakers) {
    const s0 = Date.now()
    try {
      const r = await speakWith(c, spoken, lang, { fetch: (x, i) => fetch(x, i), getKey: n => Deno.env.get(n) })
      await admin.from('ai_usage').insert({ user_id: userId, purpose: 'speak', role: 'speech', provider_id: c.provider.id, model: c.model.model,
        tokens_in: 0, tokens_out: 0, cost_usd: speechCost(c.model, r.seconds), ok: true, error: null, ms: Date.now() - s0 })
      return json({ conversation_id: convId, message: { id: saved?.id ?? null, content: out.answer, meta }, spoken, audio: toBase64(r.bytes), audio_mime: r.mime })
    } catch (e) {
      await admin.from('ai_usage').insert({ user_id: userId, purpose: 'speak', role: 'speech', provider_id: c.provider.id, model: c.model.model,
        tokens_in: 0, tokens_out: 0, cost_usd: 0, ok: false, error: (e instanceof AiError ? e.message : String(e)).slice(0, 300), ms: Date.now() - s0 })
    }
  }
  return json({ conversation_id: convId, message: { id: saved?.id ?? null, content: out.answer, meta }, spoken })
})
