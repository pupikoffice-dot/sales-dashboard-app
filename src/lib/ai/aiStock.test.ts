import { describe, expect, it } from 'vitest'
import { AI_TOOLS, runTool, type Rpc } from '../../../supabase/functions/_shared/ai/tools.ts'

type Call = { fn: string; args: Record<string, unknown> }
/** Answers per database function; a function not listed answers null. */
const rpcBy = (answers: Record<string, unknown>, calls: Call[] = []): Rpc => async (fn, args) => {
  calls.push({ fn, args })
  return { data: answers[fn] ?? null, error: null }
}
const ask = async (name: string, input: Record<string, unknown>, answers: Record<string, unknown> = {}, calls: Call[] = [], scope?: string[]) =>
  JSON.parse((await runTool({ id: 't1', name, input }, rpcBy(answers, calls), scope)).content)

const b = (co: string, brand: string, units: number, value: number | null) => ({ co, brand, items: 3, inStock: 2, units, value, noCost: 0 })
const summary = { showValue: true, rows: [b('pupik', 'Bandai', 100, 900), b('pupik', 'Peg', 500, 400), b('mt', 'Funko', 55, 700)] }
const items = {
  showValue: true,
  rows: [
    { co: 'mt', brand: 'Funko', sku: 'FNK-1', name: 'one', qty: 5, cost: 10 },
    { co: 'mt', brand: 'Funko', sku: 'FNK-2', name: 'two', qty: 50, cost: 2 },
    { co: 'mt', brand: 'Funko', sku: 'FNK-3', name: 'gone', qty: 0, cost: 2 },
    { co: 'pupik', brand: 'Bandai', sku: 'BAN-1', name: 'ban', qty: 100, cost: 9 },
  ],
}
const asOf = { pupik: '2026-12-27 12:20', mt: '2026-12-24 12:20' }
const stockAnswers = { get_stock_by_brand: summary, get_stock_items: items, ai_stock_asof: asOf }

describe('stock_by_brand', () => {
  it('is offered to the model, with stock_history', () => {
    const names = AI_TOOLS.map(t => t.name)
    expect(names).toContain('stock_by_brand')
    expect(names).toContain('stock_history')
  })

  it('lists the brands of one company by value, with totals and the load time', async () => {
    const calls: Call[] = []
    const r = await ask('stock_by_brand', { company: 'pupik' }, stockAnswers, calls)
    expect(r.brands.map((x: { brand: string }) => x.brand)).toEqual(['Bandai', 'Peg'])
    expect(r.totals).toEqual({ units: 600, value: 1300 })
    expect(r.asOf).toBe('2026-12-27 12:20')
    expect(calls.map(c => c.fn)).not.toContain('get_stock_items')
  })

  it('gives no values to a user who may not see costs, and sorts by pieces', async () => {
    const hidden = { showValue: false, rows: [b('pupik', 'Bandai', 100, null), b('pupik', 'Peg', 500, null)] }
    const r = await ask('stock_by_brand', { company: 'pupik' }, { ...stockAnswers, get_stock_by_brand: hidden })
    expect(r.brands.map((x: { brand: string }) => x.brand)).toEqual(['Peg', 'Bandai'])
    expect(r.totals).toEqual({ units: 600 })
    expect(r.brands[0]).not.toHaveProperty('value')
  })

  it('lists one brand\'s stocked items, most pieces first', async () => {
    const r = await ask('stock_by_brand', { company: 'mt', brand: 'fun' }, stockAnswers)
    expect(r.items.map((x: { sku: string }) => x.sku)).toEqual(['FNK-2', 'FNK-1'])
    expect(r.items[0]).toMatchObject({ qty: 50, value: 100 })
  })

  it('points to the company that holds a brand the asked company does not', async () => {
    const r = await ask('stock_by_brand', { company: 'pupik', brand: 'funko' }, stockAnswers)
    expect(r.notInThisCompany).toBe(true)
    expect(r.alsoHeldIn).toEqual([{ company: 'mt', brand: 'Funko', units: 55, value: 700, asOf: '2026-12-24 12:20' }])
  })

  it('does not point to a company left out of the question', async () => {
    const r = await ask('stock_by_brand', { company: 'pupik', brand: 'funko' }, stockAnswers, [], ['pupik'])
    expect(r.alsoHeldIn).toBeUndefined()
    expect(r.noMatch).toBe(true)
  })

  it('says it sees nothing, not zero, when the database gives no rows', async () => {
    const r = await ask('stock_by_brand', { company: 'pupik' }, { get_stock_by_brand: { showValue: false, rows: [] } })
    expect(r.noData).toBe(true)
  })
})

describe('stock_history', () => {
  it('passes the dates and filters to the database', async () => {
    const calls: Call[] = []
    await ask('stock_history', { company: 'mt', from: '2026-09-01', to: '2026-12-01', brand: ' Funko ' }, { ai_stock_history: { points: [] } }, calls)
    await ask('stock_history', { company: 'pupik', sku: 'BAN-1' }, { ai_stock_history: { points: [] } }, calls)
    expect(calls).toEqual([
      { fn: 'ai_stock_history', args: { p_company: 'mt', p_from: '2026-09-01', p_to: '2026-12-01', p_sku: null, p_brand: 'Funko' } },
      { fn: 'ai_stock_history', args: { p_company: 'pupik', p_from: null, p_to: null, p_sku: 'BAN-1', p_brand: null } },
    ])
  })

  it('says no access when the database answers null', async () => {
    expect((await ask('stock_history', { company: 'pupik' })).noAccess).toBe(true)
    expect((await ask('stock_by_brand', { company: 'pupik' })).noAccess).toBe(true)
  })

  it('never asks the database about Grow, and keeps to the ticked companies', async () => {
    const calls: Call[] = []
    expect((await ask('stock_history', { company: 'grow' }, {}, calls)).noData).toBe(true)
    expect((await ask('stock_by_brand', { company: 'grow' }, {}, calls)).noData).toBe(true)
    expect((await ask('stock_history', { company: 'mt' }, {}, calls, ['pupik'])).error).toBeTruthy()
    expect(calls).toEqual([])
  })
})
