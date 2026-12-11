import { describe, expect, it } from 'vitest'
import { buildSystem, scopeLine } from '../../../supabase/functions/_shared/ai/chat.ts'
import { resolveScope, runTool } from '../../../supabase/functions/_shared/ai/tools.ts'

describe('resolveScope: which companies a question covers', () => {
  it('uses all of the user\'s companies when nothing is asked', () => {
    expect(resolveScope(undefined, ['pupik', 'mt'])).toEqual(['pupik', 'mt'])
    expect(resolveScope([], ['pupik', 'mt'])).toEqual(['pupik', 'mt'])
  })
  it('keeps only the ticked companies', () => {
    expect(resolveScope(['mt'], ['pupik', 'mt', 'grow'])).toEqual(['mt'])
  })
  it('a user with one company always gets that company', () => {
    expect(resolveScope(['mt', 'gold'], ['pupik'])).toEqual(['pupik'])
    expect(resolveScope(undefined, ['pupik'])).toEqual(['pupik'])
  })
  it('a forged company the user may not see is dropped, never added', () => {
    expect(resolveScope(['gold', 'pupik'], ['pupik', 'mt'])).toEqual(['pupik'])
    expect(resolveScope(['gold'], ['pupik', 'mt'])).toEqual(['pupik', 'mt'])
  })
  it('ignores junk', () => {
    expect(resolveScope('pupik', ['pupik'])).toEqual(['pupik'])
    expect(resolveScope([1, null, 'pupik'], ['pupik', 'x', 5])).toEqual(['pupik'])
    expect(resolveScope(['pupik'], null)).toEqual([])
  })
})

describe('scope in the instructions', () => {
  const base = { today: '2026-12-11', userName: 'Roy', access: { companies: ['pupik', 'mt'] } }
  it('says nothing when no scope is given', () => {
    expect(scopeLine(undefined)).toBeNull()
    expect(buildSystem(base)).not.toContain('FOR THIS QUESTION')
  })
  it('one company: use it, do not ask', () => {
    expect(buildSystem({ ...base, companies: ['pupik'] })).toContain('COMPANY FOR THIS QUESTION: pupik only')
  })
  it('several companies: each one, labelled, same name shown in every company', () => {
    const s = buildSystem({ ...base, companies: ['pupik', 'mt'] })
    expect(s).toContain('COMPANIES FOR THIS QUESTION: pupik, mt')
    expect(s).toContain('labelled by company')
    expect(s).toContain('more than one company')
  })
})

describe('tools refuse companies outside the question\'s scope', () => {
  const rpcCalls: string[] = []
  const rpc = async (fn: string) => { rpcCalls.push(fn); return { data: { hits: [] }, error: null } }
  const tc = (company: string) => ({ id: '1', name: 'find_clients', input: { company, query: 'abc' } })
  it('allows a ticked company', async () => {
    rpcCalls.length = 0
    const r = await runTool(tc('mt'), rpc, ['pupik', 'mt'])
    expect(r.isError).toBeFalsy()
    expect(rpcCalls).toEqual(['search_purchase_clients'])
  })
  it('refuses an unticked company without touching the database', async () => {
    rpcCalls.length = 0
    const r = await runTool(tc('grow'), rpc, ['pupik', 'mt'])
    expect(r.isError).toBe(true)
    expect(r.content).toContain('limited this question')
    expect(rpcCalls).toEqual([])
  })
  it('no scope = no extra limit (database still decides)', async () => {
    rpcCalls.length = 0
    const r = await runTool(tc('grow'), rpc)
    expect(r.isError).toBeFalsy()
    expect(rpcCalls).toEqual(['search_purchase_clients'])
  })
})
