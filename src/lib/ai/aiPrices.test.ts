import { describe, expect, it } from 'vitest'
import { findOpenRouter, normId, perMillion, planCheaper, planChanges, planUnmatched, type OrModel } from '../../../supabase/functions/_shared/ai/prices'
import type { ModelRow } from '../../../supabase/functions/_shared/ai/types'

const row = (o: Partial<ModelRow>): ModelRow => ({
  id: 1, provider_id: 'anthropic', model: 'claude-haiku-5-5', label: 'Haiku', role: 'retrieval', enabled: true, is_default: true,
  price_in_per_m: 0.1, price_out_per_m: 0.5, max_tokens: 8000, options: {}, fallback_order: 10, ...o,
})
const or = (id: string, i: string, o: string, extra: Partial<OrModel> = {}): OrModel =>
  ({ id, pricing: { prompt: i, completion: o }, context_length: 200_000, supported_parameters: ['tools'], ...extra })

describe('price check helpers', () => {
  it('turns per-token prices into dollars per million, and ignores variable prices', () => {
    expect(perMillion('0.0000003')).toBe(0.3)
    expect(perMillion('-1')).toBeNull()
    expect(perMillion(undefined)).toBeNull()
  })
  it('matches ids across dots, dashes and date suffixes', () => {
    expect(normId('Claude-Haiku-5.5')).toBe('claude-haiku-5-5')
    expect(normId('gpt-5-mini-2026-01-05')).toBe('gpt-5-mini')
    const list = [or('anthropic/claude-haiku-5.5', '0.0000002', '0.000001')]
    expect(findOpenRouter('anthropic', 'claude-haiku-5-5', list)?.id).toBe('anthropic/claude-haiku-5.5')
    expect(findOpenRouter('openai', 'claude-haiku-5-5', list)).toBeNull()
    expect(findOpenRouter('openrouter', 'ANTHROPIC/claude-haiku-5.5', list)?.id).toBe('anthropic/claude-haiku-5.5')
  })
  it('suggests a change only when a price differs by more than 2%', () => {
    const list = [or('anthropic/claude-haiku-5.5', '0.0000002', '0.0000005')]
    const s = planChanges([row({})], list, new Set())
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ kind: 'change', new_in: 0.2, new_out: 0.5 })
    expect(planChanges([row({ price_in_per_m: 0.2, price_out_per_m: 0.5 })], list, new Set())).toHaveLength(0)
    expect(planChanges([row({})], list, new Set(['change:1:0.2:0.5']))).toHaveLength(0)   // dismissed before
  })
  it('never touches voice rows or models it cannot match', () => {
    const list = [or('anthropic/claude-haiku-5.5', '0.0000002', '0.0000005')]
    expect(planChanges([row({ role: 'voice' }), row({ id: 3, role: 'speech' }), row({ id: 2, model: 'unknown-model' })], list, new Set())).toHaveLength(0)
  })
  it('reports models that are not on the list, but not voice rows or matched ones', () => {
    const list = [or('anthropic/claude-haiku-5.5', '0.0000002', '0.0000005')]
    const s = planUnmatched([row({}), row({ id: 2, model: 'old-model' }), row({ id: 3, role: 'voice', model: 'x' }), row({ id: 4, role: 'speech', model: 'gpt-4o-mini-tts' })], list, new Set())
    expect(s.map(x => x.model_id)).toEqual([2])
    expect(planUnmatched([row({ id: 2, model: 'old-model' })], list, new Set(['unmatched:2']))).toHaveLength(0)
  })
  it('lists up to 3 clearly cheaper tool-capable alternatives, cheapest first, never free or tiny-context ones', () => {
    const list = [
      or('qwen/a', '0.00000002', '0.0000001'), or('qwen/b', '0.00000003', '0.0000001'), or('deepseek/c', '0.00000004', '0.0000001'),
      or('google/d', '0.00000005', '0.0000001'), or('qwen/free:free', '0.000000001', '0.000000001'), or('qwen/a:batch', '0.00000001', '0.00000001'),
      or('qwen/small', '0.00000001', '0.00000001', { context_length: 8000 }), or('openai/pricey', '0.000001', '0.000002'),
      or('qwen/notools', '0.00000001', '0.00000001', { supported_parameters: [] }),
    ]
    const s = planCheaper([row({})], list, new Set())
    expect(s.map(x => x.alt_model)).toEqual(['qwen/a', 'qwen/b', 'deepseek/c'])
    expect(planCheaper([row({})], list, new Set(['cheaper:1:qwen/a'])).map(x => x.alt_model)).toEqual(['qwen/b', 'deepseek/c', 'google/d'])
  })
})
