// Google Gemini generateContent API (raw HTTP). The key goes in a header, never in the URL.
import type { ChatTurn, HttpRequest, ModelRequest, ModelResponse, ModelRow, ProviderRow, StopReason } from './types.ts'

type Part = Record<string, unknown>

/** Gemini accepts a subset of JSON Schema: drop the keys it rejects (additionalProperties, $schema). */
export function geminiSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(geminiSchema)
  if (s && typeof s === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
      if (k === 'additionalProperties' || k === '$schema') continue
      out[k] = geminiSchema(v)
    }
    return out
  }
  return s
}

function toContents(turns: ChatTurn[], model: string): { role: 'user' | 'model'; parts: Part[] }[] {
  return turns.map(t => {
    if (t.role === 'user') return { role: 'user' as const, parts: [{ text: t.text }] }
    if (t.role === 'tool') {
      return { role: 'user' as const, parts: t.results.map(r => ({ functionResponse: { name: r.name, response: { content: r.content, ...(r.isError ? { error: true } : {}) } } })) }
    }
    if (t.raw && t.raw.kind === 'gemini' && t.raw.model === model) return t.raw.data as { role: 'model'; parts: Part[] }
    const parts: Part[] = []
    if (t.text) parts.push({ text: t.text })
    for (const c of t.toolCalls) parts.push({ functionCall: { name: c.name, args: c.input } })
    return { role: 'model' as const, parts }
  })
}

export function geminiRequest(p: ProviderRow, m: ModelRow, req: ModelRequest, apiKey: string): HttpRequest {
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: toContents(req.turns, m.model),
    generationConfig: { maxOutputTokens: req.maxTokens ?? m.max_tokens },
  }
  if (req.tools?.length) {
    body.tools = [{ functionDeclarations: req.tools.map(t => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }]
  }
  return {
    url: `${p.base_url.replace(/\/$/, '')}/models/${encodeURIComponent(m.model)}:generateContent`,
    init: { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body: JSON.stringify(body) },
  }
}

export function geminiParse(m: ModelRow, json: Record<string, unknown>): ModelResponse {
  const cand = ((json.candidates ?? []) as Record<string, unknown>[])[0] ?? {}
  const content = (cand.content ?? { role: 'model', parts: [] }) as { role: 'model'; parts: Part[] }
  const parts = content.parts ?? []
  const text = parts.filter(x => typeof x.text === 'string' && !x.thought).map(x => String(x.text)).join('')
  const toolCalls = parts
    .filter(x => x.functionCall)
    .map((x, i) => {
      const fc = x.functionCall as { name: string; args?: Record<string, unknown>; id?: string }
      return { id: fc.id ?? `${fc.name}-${i}`, name: fc.name, input: fc.args ?? {} }
    })
  const reason = String(cand.finishReason ?? '')
  let stop: StopReason = 'other'
  if (toolCalls.length) stop = 'tool'
  else if (reason === 'STOP') stop = 'end'
  else if (reason === 'MAX_TOKENS') stop = 'max_tokens'
  else if (['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION'].includes(reason)) stop = 'refusal'
  if (!json.candidates && (json.promptFeedback as Record<string, unknown> | undefined)?.blockReason) stop = 'refusal'
  const u = (json.usageMetadata ?? {}) as Record<string, number>
  return {
    text,
    toolCalls,
    stop,
    usage: { tokensIn: u.promptTokenCount ?? 0, tokensOut: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) },
    raw: { kind: 'gemini', model: m.model, data: content },
  }
}
