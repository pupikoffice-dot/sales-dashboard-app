// Anthropic Messages API (raw HTTP, API version 2026-10-21: no temperature / top_p / top_k).
// Tool choice stays 'auto' (forced tool choice is rejected by the current Claude models).
import type { ChatTurn, HttpRequest, ModelRequest, ModelResponse, ModelRow, ProviderRow, StopReason } from './types.ts'

const API_VERSION = '2026-10-21'

type Block = Record<string, unknown>

function toMessages(turns: ChatTurn[], model: string): { role: 'user' | 'assistant'; content: string | Block[] }[] {
  return turns.map(t => {
    if (t.role === 'user') return { role: 'user' as const, content: t.text }
    if (t.role === 'tool') {
      return {
        role: 'user' as const,
        content: t.results.map(r => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })),
      }
    }
    // assistant: replay the model's own blocks unchanged when they came from this same model (thinking blocks must not be edited)
    if (t.raw && t.raw.kind === 'anthropic' && t.raw.model === model) return { role: 'assistant' as const, content: t.raw.data as Block[] }
    const blocks: Block[] = []
    if (t.text) blocks.push({ type: 'text', text: t.text })
    for (const c of t.toolCalls) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.input })
    return { role: 'assistant' as const, content: blocks }
  })
}

export function anthropicRequest(p: ProviderRow, m: ModelRow, req: ModelRequest, apiKey: string): HttpRequest {
  const body: Record<string, unknown> = {
    model: m.model,
    max_tokens: req.maxTokens ?? m.max_tokens,
    system: req.system,
    messages: toMessages(req.turns, m.model),
  }
  if (req.tools?.length) {
    body.tools = req.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }))
  }
  const effort = m.options?.effort
  if (typeof effort === 'string') body.output_config = { effort }
  return {
    url: `${p.base_url.replace(/\/$/, '')}/messages`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': API_VERSION },
      body: JSON.stringify(body),
    },
  }
}

const STOP: Record<string, StopReason> = { end_turn: 'end', stop_sequence: 'end', tool_use: 'tool', max_tokens: 'max_tokens', refusal: 'refusal' }

export function anthropicParse(m: ModelRow, json: Record<string, unknown>): ModelResponse {
  const content = (json.content ?? []) as Block[]
  const text = content.filter(b => b.type === 'text').map(b => String(b.text ?? '')).join('')
  const toolCalls = content
    .filter(b => b.type === 'tool_use')
    .map(b => ({ id: String(b.id), name: String(b.name), input: (b.input ?? {}) as Record<string, unknown> }))
  const u = (json.usage ?? {}) as Record<string, number>
  return {
    text,
    toolCalls,
    stop: STOP[String(json.stop_reason)] ?? 'other',
    usage: {
      tokensIn: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
      tokensOut: u.output_tokens ?? 0,
    },
    raw: { kind: 'anthropic', model: m.model, data: content },
  }
}
