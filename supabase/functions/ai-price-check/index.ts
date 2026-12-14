// ai-price-check: compares our AI model prices with OpenRouter's public price list and writes SUGGESTIONS (never changes prices itself).
//   Called weekly by pg_cron (anon key, body {cron:true}; refuses to run twice within 6 days) and by a super admin's
//   "Check prices now" button (their own login). Returns { ok, models_seen, changes, cheaper } or { error }.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { planChanges, planCheaper, planUnmatched, type OrModel } from '../_shared/ai/prices.ts'
import type { ModelRow } from '../_shared/ai/types.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** The platform has already verified the token's signature; this only reads which role it carries. */
const tokenRole = (auth: string): string | null => {
  try { return JSON.parse(atob(auth.replace(/^Bearer /, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null } catch { return null }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const auth = req.headers.get('Authorization') ?? ''
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Who is calling: a signed-in super admin, or the weekly schedule (anon key).
  const userDb = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: u } = await userDb.auth.getUser()
  let manual = false
  if (u.user) {
    const { data: isAdmin } = await userDb.rpc('is_super_admin')
    if (isAdmin !== true) return json({ error: 'Super admin only.' }, 403)
    manual = true
  } else if (tokenRole(auth) !== 'anon') {
    return json({ error: 'not signed in' }, 401)
  }
  if (!manual) {
    const since = new Date(Date.now() - 6 * 86_400_000).toISOString()
    const { data: recent } = await admin.from('ai_price_checks').select('id').eq('ok', true).gte('at', since).limit(1)
    if (recent?.length) return json({ ok: true, skipped: 'checked within the last 6 days' })
  }

  const fail = async (error: string, status = 502) => {
    await admin.from('ai_price_checks').insert({ ok: false, error: error.slice(0, 300) })
    return json({ error }, status)
  }
  let list: OrModel[]
  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(30_000) })
    if (!res.ok) return await fail(`OpenRouter price list: HTTP ${res.status}`)
    list = ((await res.json()) as { data?: OrModel[] }).data ?? []
  } catch (e) { return await fail(`OpenRouter price list unreachable: ${e instanceof Error ? e.message : String(e)}`) }
  if (list.length < 20) return await fail('OpenRouter price list looks empty; nothing changed.')

  const [mq, dq] = await Promise.all([
    admin.from('ai_models').select('*'),
    admin.from('ai_price_suggestions').select('kind, model_id, new_in, new_out, alt_model').eq('status', 'dismissed'),
  ])
  if (mq.error || dq.error) return await fail('AI settings could not be read', 500)
  const models = (mq.data as ModelRow[]).map(m => ({
    ...m,
    price_in_per_m: m.price_in_per_m === null ? null : Number(m.price_in_per_m),
    price_out_per_m: m.price_out_per_m === null ? null : Number(m.price_out_per_m),
  }))
  const dismissed = new Set((dq.data ?? []).map(d => d.kind === 'change' ? `change:${d.model_id}:${Number(d.new_in)}:${Number(d.new_out)}` : d.kind === 'unmatched' ? `unmatched:${d.model_id}` : `cheaper:${d.model_id}:${d.alt_model}`))

  const changes = planChanges(models, list, dismissed)
  const cheaper = planCheaper(models, list, dismissed)
  const unmatched = planUnmatched(models, list, dismissed)
  // The newest check replaces the earlier pending suggestions; decided ones stay as history.
  await admin.from('ai_price_suggestions').delete().eq('status', 'pending')
  const rows = [...changes, ...cheaper, ...unmatched]
  if (rows.length) {
    const { error } = await admin.from('ai_price_suggestions').insert(rows)
    if (error) return await fail(error.message, 500)
  }
  await admin.from('ai_price_checks').insert({ ok: true, models_seen: list.length, changes: changes.length, cheaper: cheaper.length })
  return json({ ok: true, models_seen: list.length, changes: changes.length, cheaper: cheaper.length, unmatched: unmatched.length })
})
