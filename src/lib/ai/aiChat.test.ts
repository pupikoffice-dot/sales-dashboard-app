import { describe, expect, it } from 'vitest'
import { buildSystem, glossaryLines, looksLikeAnalysis, runChat, type ChatInput } from '../../../supabase/functions/_shared/ai/chat.ts'
import type { Candidate } from '../../../supabase/functions/_shared/ai/call.ts'
import type { ModelRole, ModelRow, ProviderRow } from '../../../supabase/functions/_shared/ai/types.ts'

const provider: ProviderRow = { id: 'p', label: 'P', kind: 'openai_compatible', base_url: 'https://x.test/v1', key_secret_name: 'K', data_in_china: false, enabled: true }
let n = 1
const cand = (role: ModelRole, model = `${role}-m`): Candidate => ({
  provider,
  model: { id: n++, provider_id: 'p', model, label: model, role, enabled: true, is_default: true, price_in_per_m: 1, price_out_per_m: 2, max_tokens: 1000, options: {}, fallback_order: 1 } as ModelRow,
})
const reply = (msg: Record<string, unknown>, finish = 'stop') => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: msg, finish_reason: finish }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }) })

function setup(over: Partial<ChatInput> & { script: Array<ReturnType<typeof reply>>; models?: Partial<Record<ModelRole, Candidate[]>> }) {
  const sent: Array<{ model: string; body: Record<string, unknown> }> = []
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []
  let i = 0
  const models = { retrieval: [cand('retrieval')], analysis: [cand('analysis')], router: [], ...over.models }
  const input: ChatInput = {
    question: 'Last price of VTHH-1 for client 55?', history: [], deep: false, today: '2026-12-09', userName: 'Roy', access: { companies: ['pupik'] },
    candidates: role => models[role] ?? [],
    rpc: async (fn, args) => { rpcCalls.push({ fn, args }); return { data: { lines: [{ unitPrice: 12 }] }, error: null } },
    deps: { getKey: () => 'secret', fetch: async (_u, init) => { const b = JSON.parse(String(init.body)); sent.push({ model: b.model, body: b }); return over.script[i++] } },
    ...over,
  }
  return { input, sent, rpcCalls }
}

describe('routing', () => {
  it('uses rules for analysis wording in English and Hebrew', () => {
    expect(looksLikeAnalysis('Why did sales drop in March?')).toBe(true)
    expect(looksLikeAnalysis('למה המכירות ירדו?')).toBe(true)
    expect(looksLikeAnalysis('last 3 orders of VTHH-00001')).toBe(false)
  })
  it('deep button forces the analysis model', async () => {
    const { input, sent } = setup({ deep: true, script: [reply({ content: 'ok' })] })
    const out = await runChat(input)
    expect(out.mode).toBe('analysis')
    expect(out.routedBy).toBe('deep-button')
    expect(sent[0].model).toBe('analysis-m')
  })
  it('a plain look-up goes to the retrieval model and needs no router', async () => {
    const { input, sent } = setup({ script: [reply({ content: 'ok' })] })
    const out = await runChat(input)
    expect(out.mode).toBe('lookup')
    expect(sent.map(s => s.model)).toEqual(['retrieval-m'])
  })
  it('asks the router model when rules are silent, and the router cost is logged', async () => {
    const { input, sent } = setup({ models: { router: [cand('router')] }, script: [reply({ content: 'ANALYSIS' }), reply({ content: 'deep answer' })] })
    const out = await runChat(input)
    expect(out.mode).toBe('analysis')
    expect(out.routedBy).toBe('router-model')
    expect(sent.map(s => s.model)).toEqual(['router-m', 'analysis-m'])
    expect(out.calls.map(c => c.purpose)).toEqual(['router', 'chat'])
  })
  it('falls back to the look-up model, with a note, when no analysis model is on', async () => {
    const { input } = setup({ deep: true, models: { analysis: [] }, script: [reply({ content: 'ok' })] })
    const out = await runChat(input)
    expect(out.mode).toBe('lookup')
    expect(out.routedBy).toBe('no-analysis-model')
    expect(out.note).toMatch(/No deep-analysis model/)
  })
})

describe('tool loop', () => {
  it('runs the requested tool with the caller\'s database client and then answers', async () => {
    const call = reply({ content: null, tool_calls: [{ id: 'c1', function: { name: 'last_price', arguments: JSON.stringify({ company: 'pupik', sku: 'VTHH-1', client_id: '55' }) } }] }, 'tool_calls')
    const { input, sent, rpcCalls } = setup({ script: [call, reply({ content: 'The last price was 12.' })] })
    const out = await runChat(input)
    expect(out.answer).toBe('The last price was 12.')
    expect(out.toolsUsed).toEqual(['last_price'])
    expect(rpcCalls).toHaveLength(1)
    expect(rpcCalls[0].fn).toBe('ai_item_lines')
    expect(rpcCalls[0].args.p_client_id).toBe('55')
    // second request carries the tool result
    expect(JSON.stringify(sent[1].body.messages)).toContain('unitPrice')
    expect(out.costUsd).toBeGreaterThan(0)
  })
  it('stops after the round limit and still returns an answer', async () => {
    const call = reply({ content: null, tool_calls: [{ id: 'c', function: { name: 'my_access', arguments: '{}' } }] }, 'tool_calls')
    const { input, sent } = setup({ maxToolRounds: 2, script: [call, call, reply({ content: 'final' })] })
    const out = await runChat(input)
    expect(out.answer).toBe('final')
    expect(sent[2].body.tools).toBeUndefined()   // last round offers no tools
  })
})

describe('instructions', () => {
  it('adds switched-on glossary entries as rules, and nothing when there are none', () => {
    const base = { today: '2026-12-09', userName: 'Roy', access: {} }
    expect(buildSystem(base)).not.toContain('GLOSSARY')
    const s = buildSystem({ ...base, glossary: [{ term: 'Shilav', meaning: 'clients whose name starts with שילב' }] })
    expect(s).toContain('BUSINESS GLOSSARY')
    expect(s).toContain('- Shilav: clients whose name starts with שילב')
    expect(glossaryLines([{ term: 'a', meaning: 'x'.repeat(50) }, { term: 'b', meaning: 'y' }], 40)).toEqual([])
  })
  it('state the user access and forbid inventing data', () => {
    const s = buildSystem({ today: '2026-12-09', userName: 'Roy', access: { limitedToAgents: ['27'] } })
    expect(s).toContain('"limitedToAgents":["27"]')
    expect(s).toMatch(/Never invent/)
    expect(s).toContain('2026-12-09')
  })
})
