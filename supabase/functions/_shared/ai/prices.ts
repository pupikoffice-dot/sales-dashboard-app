// Weekly price check: compares our model prices with OpenRouter's public price list and proposes changes.
// Pure TypeScript so the web app's tests can import it. It only PROPOSES; a super admin applies a suggestion.
import { isAudioRole, type ModelRow } from './types.ts'

export interface OrModel {
  id: string
  context_length?: number
  pricing?: { prompt?: string; completion?: string }
  supported_parameters?: string[]
}

export interface Suggestion {
  kind: 'change' | 'cheaper' | 'unmatched'
  model_id: number
  old_in: number | null; old_out: number | null
  new_in: number | null; new_out: number | null
  alt_model: string | null
  note: string
}

/** Our provider id -> OpenRouter vendor prefix. Providers not listed (or OpenRouter itself) match by the full id. */
const VENDOR: Record<string, string> = { anthropic: 'anthropic', openai: 'openai', gemini: 'google', deepseek: 'deepseek', qwen: 'qwen' }
/** Vendors whose models may be suggested as cheaper alternatives. */
const ALT_VENDORS = new Set(['anthropic', 'openai', 'google', 'qwen', 'deepseek', 'moonshotai'])

/** Ids differ in dots vs dashes and date suffixes between providers: compare on a normalised form. */
export const normId = (s: string): string =>
  s.toLowerCase().replace(/\./g, '-').replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '').replace(/-latest$/, '')

/** USD per million tokens from OpenRouter's per-token price string; null when unknown or variable (negative). */
export function perMillion(v: unknown): number | null {
  const n = Number(v)
  if (v === undefined || v === null || v === '' || !Number.isFinite(n) || n < 0) return null
  return Math.round(n * 1e6 * 10000) / 10000
}

export function findOpenRouter(providerId: string, model: string, list: OrModel[]): OrModel | null {
  const vendor = VENDOR[providerId]
  const want = vendor ? `${vendor}/${normId(model)}` : normId(model)
  return list.find(m => normId(m.id) === want) ?? null
}

const differs = (a: number | null, b: number): boolean => a === null || Math.abs(a - b) > Math.max(0.0001, Math.abs(a) * 0.02)

/** Price changes for our chat models (voice rows are priced per minute, which this list does not carry). */
export function planChanges(models: ModelRow[], list: OrModel[], dismissed: Set<string>): Suggestion[] {
  const out: Suggestion[] = []
  for (const m of models) {
    if (isAudioRole(m.role)) continue
    const or = findOpenRouter(m.provider_id, m.model, list)
    const pin = perMillion(or?.pricing?.prompt), pout = perMillion(or?.pricing?.completion)
    if (!or || pin === null || pout === null) continue
    if (!differs(m.price_in_per_m, pin) && !differs(m.price_out_per_m, pout)) continue
    if (dismissed.has(`change:${m.id}:${pin}:${pout}`)) continue
    out.push({ kind: 'change', model_id: m.id, old_in: m.price_in_per_m, old_out: m.price_out_per_m, new_in: pin, new_out: pout, alt_model: or.id,
      note: `OpenRouter lists ${or.id} at $${pin} in / $${pout} out per million tokens.` })
  }
  return out
}

/** Models that are not on the list at all (retired, renamed or never listed): shown so an outdated model id gets noticed. */
export function planUnmatched(models: ModelRow[], list: OrModel[], dismissed: Set<string>): Suggestion[] {
  return models
    .filter(m => !isAudioRole(m.role) && !dismissed.has(`unmatched:${m.id}`)
      && (perMillion(findOpenRouter(m.provider_id, m.model, list)?.pricing?.prompt) === null || perMillion(findOpenRouter(m.provider_id, m.model, list)?.pricing?.completion) === null))
    .map(m => ({ kind: 'unmatched' as const, model_id: m.id, old_in: m.price_in_per_m, old_out: m.price_out_per_m, new_in: null, new_out: null, alt_model: null,
      note: 'Not found (or no fixed price) on the OpenRouter list, so it was not price-checked. The model id may be outdated or the model retired.' }))
}

const blended = (i: number, o: number): number => i + 3 * o   // answers are mostly input; 3:1 weights output a little

/** Up to 3 cheaper alternatives to the default look-up model: tool-capable, 100k+ context, from known vendors, under 70% of its price. Information only. */
export function planCheaper(models: ModelRow[], list: OrModel[], dismissed: Set<string>): Suggestion[] {
  const cur = models.find(m => m.role === 'retrieval' && m.is_default && m.price_in_per_m !== null && m.price_out_per_m !== null)
  if (!cur) return []
  const limit = blended(Number(cur.price_in_per_m), Number(cur.price_out_per_m)) * 0.7
  const own = new Set(models.map(m => normId(m.model)))
  return list
    .map(m => ({ m, i: perMillion(m.pricing?.prompt), o: perMillion(m.pricing?.completion) }))
    .filter(x => x.i !== null && x.o !== null && x.i > 0 && x.o > 0
      && ALT_VENDORS.has(x.m.id.split('/')[0]) && !x.m.id.includes(':') && !x.m.id.startsWith('~')
      && (x.m.context_length ?? 0) >= 100_000 && (x.m.supported_parameters ?? []).includes('tools')
      && blended(x.i as number, x.o as number) < limit
      && !own.has(normId(x.m.id.split('/').slice(1).join('/')))
      && !dismissed.has(`cheaper:${cur.id}:${x.m.id}`))
    .sort((a, b) => blended(a.i as number, a.o as number) - blended(b.i as number, b.o as number))
    .slice(0, 3)
    .map(x => ({ kind: 'cheaper' as const, model_id: cur.id, old_in: cur.price_in_per_m, old_out: cur.price_out_per_m,
      new_in: x.i as number, new_out: x.o as number, alt_model: x.m.id,
      note: `Cheaper than ${cur.label}. ${Math.round((x.m.context_length ?? 0) / 1000)}k context, supports tools. Check where it runs and try it before relying on it.` }))
}
