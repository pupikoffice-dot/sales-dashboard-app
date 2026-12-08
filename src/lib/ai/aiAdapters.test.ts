import { describe, expect, it } from 'vitest'
import { buildRequest, callWithFallback, costUsd, parseResponse, pickCandidates, type CallDeps } from '../../../supabase/functions/_shared/ai/call.ts'
import { geminiSchema } from '../../../supabase/functions/_shared/ai/gemini.ts'
import type { ModelRequest, ModelRow, ProviderRow } from '../../../supabase/functions/_shared/ai/types.ts'

const prov = (id: string, kind: ProviderRow['kind'], enabled = true, base_url = 'https://x.test/v1'): ProviderRow =>
  ({ id, label: id, kind, base_url, key_secret_name: `${id.toUpperCase()}_KEY`, data_in_china: false, enabled })
let nextId = 1
const model = (provider_id: string, role: ModelRow['role'], extra: Partial<ModelRow> = {}): ModelRow => ({
  id: nextId++, provider_id, model: `${provider_id}-m`, label: 'm', role, enabled: true, is_default: false,
  price_in_per_m: 1, price_out_per_m: 2, max_tokens: 1000, options: {}, fallback_order: 100, ...extra,
})

const tool = { name: 'find_client', description: 'Find a client', parameters: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'], additionalProperties: false } }
const req: ModelRequest = {
  system: 'sys',
  tools: [tool],
  turns: [
    { role: 'user', text: 'hi' },
    { role: 'assistant', text: 'looking', toolCalls: [{ id: 't1', name: 'find_client', input: { q: 'KSP' } }] },
    { role: 'tool', results: [{ id: 't1', name: 'find_client', content: '[{"id":1}]' }] },
  ],
}

describe('pickCandidates', () => {
  it('keeps only enabled models of enabled providers, default first', () => {
    const providers = [prov('a', 'anthropic'), prov('g', 'gemini', false), prov('o', 'openai_compatible')]
    const ms = [
      model('a', 'retrieval', { fallback_order: 5 }),
      model('o', 'retrieval', { is_default: true, fallback_order: 50 }),
      model('g', 'retrieval', { is_default: false }),          // provider off
      model('a', 'retrieval', { enabled: false }),            // model off
      model('a', 'analysis'),                                 // other role
    ]
    const c = pickCandidates(providers, ms, 'retrieval')
    expect(c.map(x => x.provider.id)).toEqual(['o', 'a'])
  })
})

describe('costUsd', () => {
  it('prices per million tokens', () => {
    expect(costUsd({ price_in_per_m: 4, price_out_per_m: 20 }, { tokensIn: 1_000_000, tokensOut: 500_000 })).toBeCloseTo(14)
    expect(costUsd({ price_in_per_m: null, price_out_per_m: null }, { tokensIn: 10, tokensOut: 10 })).toBe(0)
  })
})

describe('anthropic adapter', () => {
  const p = prov('anthropic', 'anthropic', true, 'https://api.anthropic.com/v1')
  const m = model('anthropic', 'analysis', { model: 'claude-opus-5-5', options: { effort: 'high' } })
  it('builds a Messages request with tools, effort and no sampling settings', () => {
    const r = buildRequest(p, m, req, 'k')
    expect(r.url).toBe('https://api.anthropic.com/v1/messages')
    expect(r.init.headers['x-api-key']).toBe('k')
    expect(r.init.headers['anthropic-version']).toBe('2026-10-21')
    const b = JSON.parse(r.init.body)
    expect(b.output_config).toEqual({ effort: 'high' })
    expect(b.temperature).toBeUndefined()
    expect(b.tool_choice).toBeUndefined()
    expect(b.tools[0].input_schema.required).toEqual(['q'])
    expect(b.messages[1].content[1]).toEqual({ type: 'tool_use', id: 't1', name: 'find_client', input: { q: 'KSP' } })
    expect(b.messages[2].content[0]).toEqual({ type: 'tool_result', tool_use_id: 't1', content: '[{"id":1}]' })
  })
  it('replays its own raw blocks (thinking kept) only for the same model', () => {
    const thinking = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 't1', name: 'find_client', input: { q: 'KSP' } }]
    const turns = [req.turns[0], { ...req.turns[1], raw: { kind: 'anthropic' as const, model: 'claude-opus-5-5', data: thinking } }, req.turns[2]]
    const same = JSON.parse(buildRequest(p, m, { ...req, turns }, 'k').init.body)
    expect(same.messages[1].content).toEqual(thinking)
    const other = JSON.parse(buildRequest(p, { ...m, model: 'claude-haiku-5-5' }, { ...req, turns }, 'k').init.body)
    expect(other.messages[1].content[0]).toEqual({ type: 'text', text: 'looking' })
  })
  it('parses text, tool calls, stop reason and usage', () => {
    const r = parseResponse(p, m, {
      content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Hello' }, { type: 'tool_use', id: 'x', name: 'find_client', input: { q: 'a' } }],
      stop_reason: 'tool_use', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 },
    })
    expect(r.text).toBe('Hello')
    expect(r.toolCalls).toEqual([{ id: 'x', name: 'find_client', input: { q: 'a' } }])
    expect(r.stop).toBe('tool')
    expect(r.usage).toEqual({ tokensIn: 15, tokensOut: 7 })
  })
  it('maps refusal', () => {
    expect(parseResponse(p, m, { content: [], stop_reason: 'refusal' }).stop).toBe('refusal')
  })
})

describe('gemini adapter', () => {
  const p = prov('gemini', 'gemini', true, 'https://generativelanguage.googleapis.com/v1beta')
  const m = model('gemini', 'retrieval', { model: 'gemini-2.5-flash' })
  it('puts the key in a header, not the URL, and strips unsupported schema keys', () => {
    const r = buildRequest(p, m, req, 'secret')
    expect(r.url).not.toContain('secret')
    expect(r.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent')
    expect(r.init.headers['x-goog-api-key']).toBe('secret')
    const b = JSON.parse(r.init.body)
    expect(b.tools[0].functionDeclarations[0].parameters.additionalProperties).toBeUndefined()
    expect(b.contents[1].parts[1]).toEqual({ functionCall: { name: 'find_client', args: { q: 'KSP' } } })
    expect(b.contents[2].parts[0].functionResponse.name).toBe('find_client')
  })
  it('geminiSchema works recursively', () => {
    expect(geminiSchema({ type: 'object', additionalProperties: false, properties: { a: { type: 'object', additionalProperties: false } } }))
      .toEqual({ type: 'object', properties: { a: { type: 'object' } } })
  })
  it('parses function calls and usage', () => {
    const r = parseResponse(p, m, {
      candidates: [{ content: { role: 'model', parts: [{ text: 'x', thought: true }, { text: 'Hi' }, { functionCall: { name: 'find_client', args: { q: 'b' } } }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, thoughtsTokenCount: 2 },
    })
    expect(r.text).toBe('Hi')
    expect(r.toolCalls[0].name).toBe('find_client')
    expect(r.stop).toBe('tool')
    expect(r.usage).toEqual({ tokensIn: 3, tokensOut: 6 })
  })
})

describe('openai-compatible adapter', () => {
  const p = prov('deepseek', 'openai_compatible', true, 'https://api.deepseek.com/v1')
  const m = model('deepseek', 'retrieval', { model: 'deepseek-chat' })
  it('builds chat completions with system message, tool calls and tool messages', () => {
    const r = buildRequest(p, m, req, 'k')
    expect(r.url).toBe('https://api.deepseek.com/v1/chat/completions')
    expect(r.init.headers.authorization).toBe('Bearer k')
    const b = JSON.parse(r.init.body)
    expect(b.max_tokens).toBe(1000)
    expect(b.messages[0]).toEqual({ role: 'system', content: 'sys' })
    expect(b.messages[2].tool_calls[0].function).toEqual({ name: 'find_client', arguments: '{"q":"KSP"}' })
    expect(b.messages[3]).toEqual({ role: 'tool', tool_call_id: 't1', content: '[{"id":1}]' })
  })
  it('uses max_completion_tokens for OpenAI itself', () => {
    const b = JSON.parse(buildRequest(prov('openai', 'openai_compatible', true, 'https://api.openai.com/v1'), m, req, 'k').init.body)
    expect(b.max_completion_tokens).toBe(1000)
    expect(b.max_tokens).toBeUndefined()
  })
  it('drops reasoning text when replaying its own message', () => {
    const turns = [req.turns[0], { ...req.turns[1], raw: { kind: 'openai_compatible' as const, model: 'deepseek-chat', data: { role: 'assistant', content: null, reasoning_content: 'long', tool_calls: [] } } }, req.turns[2]]
    const b = JSON.parse(buildRequest(p, m, { ...req, turns }, 'k').init.body)
    expect(b.messages[2].reasoning_content).toBeUndefined()
  })
  it('parses tool calls, bad JSON arguments and usage', () => {
    const r = parseResponse(p, m, {
      choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'find_client', arguments: '{"q":"z"}' } }, { id: 'c2', function: { name: 'find_client', arguments: '{bad' } }] } }],
      usage: { prompt_tokens: 8, completion_tokens: 9 },
    })
    expect(r.toolCalls[0].input).toEqual({ q: 'z' })
    expect(r.toolCalls[1].input).toEqual({ _invalid_json: '{bad' })
    expect(r.stop).toBe('tool')
    expect(r.usage).toEqual({ tokensIn: 8, tokensOut: 9 })
  })
})

describe('callWithFallback', () => {
  const pa = prov('a', 'anthropic'), po = prov('o', 'openai_compatible')
  const ma = model('a', 'retrieval'), mo = model('o', 'retrieval')
  const okBody = JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'fine' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })

  it('moves on when the first model fails and reports both attempts', async () => {
    const deps: CallDeps = {
      getKey: () => 'k',
      fetch: async url => url.includes('/messages')
        ? { ok: false, status: 529, text: async () => '{"error":{"message":"overloaded"}}' }
        : { ok: true, status: 200, text: async () => okBody },
    }
    const r = await callWithFallback([{ provider: pa, model: ma }, { provider: po, model: mo }], req, deps)
    expect(r.used.provider.id).toBe('o')
    expect(r.response.text).toBe('fine')
    expect(r.attempts.map(a => a.ok)).toEqual([false, true])
    expect(r.attempts[0].error).toContain('overloaded')
  })
  it('skips a provider whose key is missing without calling it', async () => {
    const calls: string[] = []
    const deps: CallDeps = { getKey: n => (n === 'A_KEY' ? undefined : 'k'), fetch: async url => { calls.push(url); return { ok: true, status: 200, text: async () => okBody } } }
    const r = await callWithFallback([{ provider: pa, model: ma }, { provider: po, model: mo }], req, deps)
    expect(r.used.provider.id).toBe('o')
    expect(calls).toHaveLength(1)
  })
  it('says clearly when nothing is switched on', async () => {
    await expect(callWithFallback([], req, { getKey: () => 'k', fetch: async () => ({ ok: true, status: 200, text: async () => okBody }) }))
      .rejects.toThrow(/No AI model is switched on/)
  })
})
