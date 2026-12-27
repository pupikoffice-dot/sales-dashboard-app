import { describe, expect, it } from 'vitest'
import { AI_TOOLS, runTool, type Rpc } from '../../../supabase/functions/_shared/ai/tools.ts'

type Call = { fn: string; args: Record<string, unknown> }
const rpcWith = (answer: unknown, calls: Call[] = []): Rpc => async (fn, args) => {
  calls.push({ fn, args })
  return { data: answer, error: null }
}
const ask = async (name: string, input: Record<string, unknown>, answer: unknown = {}, calls: Call[] = [], scope?: string[]) =>
  JSON.parse((await runTool({ id: 't1', name, input }, rpcWith(answer, calls), scope)).content)

const row = (sku: string, supplier: string, stock: number, months_left: number | null, extra: Record<string, unknown> = {}) => ({
  sku, item_name: `name ${sku}`, supplier, stock, months_left, rate12: 1, run_out: null, hidden: false, b2_qty: 0, b6_qty: 0,
  b6_arrival: null, last_sold: '2026-12-01', oos: stock <= 0, ...extra,
})
const cover = [
  row('FNK-1', 'Funko', 50, 6),
  row('FNK-2', 'Funko', 0, null),
  row('FNK-3', 'Funko', 10, 1.5, { b2_qty: 100 }),
  row('BAN-1', 'Bandai', 5, 0.5),
  row('FNK-9', 'Funko', 1, 0.1, { hidden: true }),
]

describe('supplier tools', () => {
  it('are offered to the model', () => {
    const names = AI_TOOLS.map(t => t.name)
    for (const n of ['supplier_orders', 'purchases', 'stock_cover', 'item_cost_history']) expect(names).toContain(n)
  })

  it('supplier_orders passes the filters to the database', async () => {
    const calls: Call[] = []
    await ask('supplier_orders', { company: 'pupik', supplier: ' Funko ' }, { lines: [] }, calls)
    expect(calls).toEqual([{ fn: 'ai_supplier_orders', args: { p_company: 'pupik', p_supplier: 'Funko', p_item: null, p_limit: 30 } }])
  })

  it('purchases passes the period, and no dates means the database default', async () => {
    const calls: Call[] = []
    await ask('purchases', { company: 'mt', from: '2026-10-01', to: '2026-10-31' }, {}, calls)
    await ask('purchases', { company: 'mt' }, {}, calls)
    expect(calls[0]).toEqual({ fn: 'ai_purchases', args: { p_company: 'mt', p_from: '2026-10-01', p_to: '2026-10-31', p_supplier: null, p_item: null, p_limit: 20 } })
    expect(calls[1].args).toMatchObject({ p_from: null, p_to: null })
  })

  it('says no access when the database answers null', async () => {
    for (const [name, input] of [['supplier_orders', { company: 'pupik' }], ['purchases', { company: 'pupik' }], ['stock_cover', { company: 'pupik' }], ['item_cost_history', { company: 'pupik', sku: 'FNK-1' }]] as const) {
      expect((await ask(name, input, null)).noAccess).toBe(true)
    }
  })

  it('never asks the database about Grow, and does not call that zero', async () => {
    const calls: Call[] = []
    for (const name of ['supplier_orders', 'purchases', 'stock_cover', 'item_cost_history']) {
      expect((await ask(name, { company: 'grow', sku: 'x' }, {}, calls)).noData).toBe(true)
    }
    expect(calls).toEqual([])
  })

  it('keeps to the companies ticked for the question', async () => {
    const calls: Call[] = []
    expect((await ask('purchases', { company: 'mt' }, {}, calls, ['pupik'])).error).toBeTruthy()
    expect(calls).toEqual([])
  })

  it('stock_cover without a supplier sums up per supplier and lists what runs out first', async () => {
    const r = await ask('stock_cover', { company: 'pupik' }, cover)
    expect(r.suppliers).toEqual([
      { supplier: 'Funko', items: 3, outOfStock: 1, under3Months: 1 },
      { supplier: 'Bandai', items: 1, outOfStock: 0, under3Months: 1 },
    ])
    expect(r.items.map((i: { sku: string }) => i.sku)).toEqual(['BAN-1', 'FNK-3', 'FNK-1'])
    expect(r.outOfStock.map((i: { sku: string }) => i.sku)).toEqual(['FNK-2'])
  })

  it('stock_cover for one supplier matches part of the name and leaves hidden items out', async () => {
    const r = await ask('stock_cover', { company: 'pupik', supplier: 'fun' }, cover)
    expect(r.items.map((i: { sku: string }) => i.sku)).toEqual(['FNK-3', 'FNK-1'])
    expect(r.items[0]).toMatchObject({ monthsLeft: 1.5, onOrder: 100, soldPerMonth: 30.4 })
  })

  it('stock_cover for an unknown supplier says nothing matched', async () => {
    expect((await ask('stock_cover', { company: 'pupik', supplier: 'zzz' }, cover)).noMatch).toBe(true)
  })

  it('stock_cover gives no figures for a supplier hidden on the page, since they can be misleading', async () => {
    const rows = [...cover, row('PEJ-1', 'Peg Juv', 0, null, { hidden: true, sup_hidden: true })]
    const r = await ask('stock_cover', { company: 'pupik', supplier: 'peg' }, rows)
    expect(r.noData).toBe(true)
    expect(r.hiddenOnPage).toEqual(['Peg Juv'])
    expect(r.items).toBeUndefined()
    expect(r.outOfStock).toBeUndefined()
  })

  it('stock_cover without a supplier leaves hidden suppliers out but names them', async () => {
    const rows = [...cover, row('PEJ-1', 'Peg Juv', 4, 2, { hidden: true, sup_hidden: true })]
    const r = await ask('stock_cover', { company: 'pupik' }, rows)
    expect(r.items.map((i: { sku: string }) => i.sku)).not.toContain('PEJ-1')
    expect(r.hiddenSuppliers).toEqual(['Peg Juv'])
  })

  it('item_cost_history states the currency and says so when there is no past import', async () => {
    const r = await ask('item_cost_history', { company: 'pupik', sku: 'FNK-1' }, { cost: null, history: [] })
    expect(r.currency).toBe('ILS')
    expect(r.noData).toBe(true)
  })
})
