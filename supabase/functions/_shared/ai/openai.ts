// OpenAI-style Chat Completions API: OpenAI, OpenRouter, DeepSeek, Qwen (DashScope) and other compatible hosts.
import type { ChatTurn, HttpRequest, ModelRequest, ModelResponse, ModelRow, ProviderRow, StopReason } from './types.ts'

type Msg = Record<string, unknown>

function toMessages(system: string, turns: ChatTurn[], model: string): Msg[] {
  const out: Msg[] = [{ role: 'system', content: system }]
  for (const t of turns) {
    if (t.role === 'user') out.push({ role: 'user', content: t.text })
    else if (t.role === 'tool') {
      for (const r of t.results) out.push({ role: 'tool', tool_call_id: r.id, content: r.isError ? `ERROR: ${r.content}` : r.content })
    } else if (t.raw && t.raw.kind === 'openai_compatible' && t.raw.model === model) {
      // replay unchanged, except reasoning text, which DeepSeek rejects when it is sent back
      const { reasoning_content: _drop, ...msg } = t.raw.data as Msg
      out.push(msg)
    } else {
      out.push({
        role: 'assistant',
        content: t.text || null,
        ...(t.toolCalls.length
          ? { tool_calls: t.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) }
          : {}),
      })
    }
  }
  return out
}

export function openaiRequest(p: ProviderRow, m: ModelRow, req: ModelRequest, apiKey: string): HttpRequest {
  const max = req.maxTokens ?? m.max_tokens
  // OpenAI's own newer models take max_completion_tokens; the compatible hosts take max_tokens
  const maxKey = p.base_url.includes('api.openai.com') ? 'max_completion_tokens' : 'max_tokens'
  const body: Record<string, unknown> = { model: m.model, messages: toMessages(req.system, req.turns, m.model), [maxKey]: max }
  if (req.tools?.length) {
    body.tools = req.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
  }
  const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` }
  if (p.base_url.includes('openrouter.ai')) headers['X-Title'] = 'Management Dashboard'
  return { url: `${p.base_url.replace(/\/$/, '')}/chat/completions`, init: { method: 'POST', headers, body: JSON.stringify(body) } }
}

const STOP: Record<string, StopReason> = { stop: 'end', tool_calls: 'tool', function_call: 'tool', length: 'max_tokens', content_filter: 'refusal' }

export function openaiParse(m: ModelRow, json: Record<string, unknown>): ModelResponse {
  const choice = ((json.choices ?? []) as Record<string, unknown>[])[0] ?? {}
  const msg = (choice.message ?? {}) as Msg
  const rawCalls = (msg.tool_calls ?? []) as { id: string; function: { name: string; arguments: string } }[]
  const toolCalls = rawCalls.map(c => {
    let input: Record<string, unknown> = {}
    try { input = c.function.arguments ? JSON.parse(c.function.arguments) : {} } catch { input = { _invalid_json: c.function.arguments } }
    return { id: c.id, name: c.function.name, input }
  })
  const u = (json.usage ?? {}) as Record<string, number>
  let stop = STOP[String(choice.finish_reason)] ?? 'other'
  if (toolCalls.length) stop = 'tool'
  return {
    text: typeof msg.content === 'string' ? msg.content : '',
    toolCalls,
    stop,
    usage: { tokensIn: u.prompt_tokens ?? 0, tokensOut: u.completion_tokens ?? 0 },
    raw: { kind: 'openai_compatible', model: m.model, data: msg },
  }
}
