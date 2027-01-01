// ai-admin: helper for the AI settings page (super admins only).
//   {action:'status'}            -> which providers have their API key secret set (true/false only; keys are never returned)
//   {action:'test', model_id:N}  -> sends a one-line test question to that model and reports answer, tokens, cost and time
//   {action:'voice_sample', model_id:N, voice, lang} -> a short spoken sentence in that voice (nothing is saved)
// The caller's own login decides access: settings are read with the caller's token (row-level security),
// and only the usage log row is written with the server key.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { callModel, costUsd } from '../_shared/ai/call.ts'
import { speechCost, toBase64, voiceSample } from '../_shared/ai/speech.ts'
import { AiError, type ModelRow, type ProviderRow } from '../_shared/ai/types.ts'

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
  const { data: userData, error: userErr } = await userDb.auth.getUser()
  if (userErr || !userData.user) return json({ error: 'not signed in' }, 401)
  const { data: isSuper, error: saErr } = await userDb.rpc('is_super_admin')
  if (saErr || isSuper !== true) return json({ error: 'super admins only' }, 403)

  let body: { action?: string; model_id?: number; voice?: string; lang?: string }
  try { body = await req.json() } catch { return json({ error: 'invalid JSON' }, 400) }

  const provQ = await userDb.from('ai_providers').select('id, label, kind, base_url, key_secret_name, data_in_china, enabled')
  if (provQ.error) return json({ error: provQ.error.message }, 500)
  const providers = provQ.data as ProviderRow[]

  if (body.action === 'status') {
    return json({ keys: Object.fromEntries(providers.map(p => [p.id, Boolean(Deno.env.get(p.key_secret_name))])) })
  }

  if (body.action === 'test') {
    const modelQ = await userDb.from('ai_models').select('*').eq('id', body.model_id ?? -1).maybeSingle()
    if (modelQ.error) return json({ error: modelQ.error.message }, 500)
    const model = modelQ.data as ModelRow | null
    if (!model) return json({ error: 'model not found' }, 404)
    const provider = providers.find(p => p.id === model.provider_id)
    if (!provider) return json({ error: 'provider not found' }, 404)

    const t0 = Date.now()
    let result: Record<string, unknown>
    let usage = { tokensIn: 0, tokensOut: 0 }
    let ok = true, error: string | null = null
    try {
      const r = await callModel({ provider, model }, {
        system: 'You are a connection test. Answer in one short line.',
        turns: [{ role: 'user', text: 'Reply with the word OK and the name of your model.' }],
        maxTokens: Math.min(model.max_tokens, 2000),
      }, { fetch: (u, i) => fetch(u, i), getKey: n => Deno.env.get(n), timeoutMs: 60_000 })
      usage = r.usage
      result = { ok: true, text: r.text.slice(0, 500), stop: r.stop }
    } catch (e) {
      ok = false
      error = e instanceof AiError ? e.message : String(e)
      result = { ok: false, error }
    }
    const cost = costUsd(model, usage)
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    await admin.from('ai_usage').insert({
      user_id: userData.user.id, purpose: 'test', role: model.role, provider_id: provider.id, model: model.model,
      tokens_in: usage.tokensIn, tokens_out: usage.tokensOut, cost_usd: cost, ok, error,
    })
    return json({ ...result, tokens_in: usage.tokensIn, tokens_out: usage.tokensOut, cost_usd: cost, ms: Date.now() - t0 })
  }

  if (body.action === 'voice_sample') {
    const modelQ = await userDb.from('ai_models').select('*').eq('id', body.model_id ?? -1).maybeSingle()
    if (modelQ.error) return json({ error: modelQ.error.message }, 500)
    const model = modelQ.data as ModelRow | null
    if (!model || model.role !== 'speech') return json({ error: 'speech model not found' }, 404)
    const provider = providers.find(p => p.id === model.provider_id)
    if (!provider) return json({ error: 'provider not found' }, 404)

    const t0 = Date.now()
    let audio = '', cost = 0, error: string | null = null
    try {
      const r = await voiceSample({ provider, model }, String(body.voice ?? ''), body.lang === 'en' ? 'en' : 'he',
        { fetch: (u, i) => fetch(u, i), getKey: n => Deno.env.get(n) })
      audio = toBase64(r.bytes)
      cost = speechCost(model, r.seconds)
    } catch (e) {
      error = e instanceof AiError ? e.message : String(e)
    }
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    await admin.from('ai_usage').insert({
      user_id: userData.user.id, purpose: 'test', role: model.role, provider_id: provider.id, model: model.model,
      tokens_in: 0, tokens_out: 0, cost_usd: cost, ok: !error, error: error?.slice(0, 300) ?? null, ms: Date.now() - t0,
    })
    return error ? json({ error }, 502) : json({ audio, audio_mime: 'audio/mpeg' })
  }

  return json({ error: 'unknown action' }, 400)
})
