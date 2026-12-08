// One call to one model, model choice per role, fallback, and cost. No Deno APIs: fetch and the key lookup are passed in.
import { anthropicParse, anthropicRequest } from './anthropic.ts'
import { geminiParse, geminiRequest } from './gemini.ts'
import { openaiParse, openaiRequest } from './openai.ts'
import { AiError, type HttpRequest, type ModelRequest, type ModelResponse, type ModelRole, type ModelRow, type ProviderRow, type Usage } from './types.ts'

export interface CallDeps {
  fetch: (url: string, init: HttpRequest['init']) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>
  /** Reads a secret by name (Deno.env.get in the edge functions). */
  getKey: (secretName: string) => string | undefined
  timeoutMs?: number
}

export interface Candidate { provider: ProviderRow; model: ModelRow }

/** The enabled models for a role, provider switched on too: the default first, then by fallback order. */
export function pickCandidates(providers: ProviderRow[], models: ModelRow[], role: ModelRole): Candidate[] {
  const byId = new Map(providers.map(p => [p.id, p]))
  return models
    .filter(m => m.role === role && m.enabled && byId.get(m.provider_id)?.enabled)
    .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.fallback_order - b.fallback_order || a.id - b.id)
    .map(m => ({ provider: byId.get(m.provider_id)!, model: m }))
}

export function costUsd(m: Pick<ModelRow, 'price_in_per_m' | 'price_out_per_m'>, u: Usage): number {
  return (u.tokensIn * Number(m.price_in_per_m ?? 0) + u.tokensOut * Number(m.price_out_per_m ?? 0)) / 1_000_000
}

export function buildRequest(p: ProviderRow, m: ModelRow, req: ModelRequest, key: string): HttpRequest {
  switch (p.kind) {
    case 'anthropic': return anthropicRequest(p, m, req, key)
    case 'gemini': return geminiRequest(p, m, req, key)
    case 'openai_compatible': return openaiRequest(p, m, req, key)
  }
}

export function parseResponse(p: ProviderRow, m: ModelRow, json: Record<string, unknown>): ModelResponse {
  switch (p.kind) {
    case 'anthropic': return anthropicParse(m, json)
    case 'gemini': return geminiParse(m, json)
    case 'openai_compatible': return openaiParse(m, json)
  }
}

/** Short, key-free error text from a provider's error body. */
function errorText(status: number, body: string): string {
  try {
    const j = JSON.parse(body)
    const msg = j?.error?.message ?? j?.message ?? j?.error
    if (typeof msg === 'string') return `HTTP ${status}: ${msg.slice(0, 300)}`
  } catch { /* not JSON */ }
  return `HTTP ${status}: ${body.slice(0, 200)}`
}

export async function callModel(c: Candidate, req: ModelRequest, deps: CallDeps): Promise<ModelResponse> {
  const key = deps.getKey(c.provider.key_secret_name)
  if (!key) throw new AiError(`The API key secret ${c.provider.key_secret_name} is not set`, null, true)
  const http = buildRequest(c.provider, c.model, req, key)
  const timeout = deps.timeoutMs ?? 120_000
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const res = await Promise.race([
      deps.fetch(http.url, http.init),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new AiError(`No answer within ${Math.round(timeout / 1000)} s`, null, true)), timeout) }),
    ])
    const body = await res.text()
    // every provider error moves on to the next model: a bad key, unknown model id or a request
    // shape one provider rejects says nothing about the next provider
    if (!res.ok) throw new AiError(errorText(res.status, body), res.status, true)
    let json: Record<string, unknown>
    try { json = JSON.parse(body) } catch { throw new AiError('The provider sent an answer that is not JSON', res.status, true) }
    return parseResponse(c.provider, c.model, json)
  } catch (e) {
    if (e instanceof AiError) throw e
    throw new AiError(`Network error: ${e instanceof Error ? e.message : String(e)}`, null, true)
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export interface Attempt { candidate: Candidate; ok: boolean; error?: string; usage?: Usage; ms: number }

/**
 * Tries the candidates in order; a failure that another model may not have (missing key, rate limit,
 * server error, unknown model) moves on to the next one. Returns the answer and every attempt (for the usage log).
 */
export async function callWithFallback(
  candidates: Candidate[], req: ModelRequest, deps: CallDeps,
): Promise<{ response: ModelResponse; used: Candidate; attempts: Attempt[] }> {
  const attempts: Attempt[] = []
  if (!candidates.length) throw new AiError('No AI model is switched on for this task. A super admin can switch one on in AI settings.', null, false)
  for (const c of candidates) {
    const t0 = Date.now()
    try {
      const response = await callModel(c, req, deps)
      attempts.push({ candidate: c, ok: true, usage: response.usage, ms: Date.now() - t0 })
      return { response, used: c, attempts }
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError(String(e))
      attempts.push({ candidate: c, ok: false, error: err.message, ms: Date.now() - t0 })
      if (!err.retryable) break
    }
  }
  const last = attempts[attempts.length - 1]
  const err = new AiError(`All models failed. Last error: ${last?.error ?? 'unknown'}`)
  ;(err as AiError & { attempts?: Attempt[] }).attempts = attempts
  throw err
}
