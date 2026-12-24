import { describe, expect, it } from 'vitest'
import { AI_TOOLS, roundDeep, runTool, trimItemCard, trimYearly, type Rpc } from '../../../supabase/functions/_shared/ai/tools.ts'

type Call = { fn: string; args: Record<string, unknown> }
function fakeRpc(answers: Record<string, unknown>, calls: Call[] = []): Rpc {
  return async (fn, args) => {
    calls.push({ fn, args })
    const a = answers[fn]
    if (a instanceof Error) return { data: null, error: { message: a.message } }
    return { data: a === undefined ? null : a, error: null }
  }
}
const tc = (name: string, input: Record<string, unknown>) => ({ id: 't1', name, input })

describe('AI tool definitions', () => {
  it('never offer "view as" to the model', () => {
    for (const t of AI_TOOLS) expect(JSON.stringify(t.parameters)).not.toMatch(/p_as|as_user|view/i)
  })
  it('have unique names and closed schemas', () => {
    expect(new Set(AI_TOOLS.map(t => t.name)).size).toBe(AI_TOOLS.length)
    for (const t of AI_TOOLS) expect(t.parameters.additionalProperties).toBe(false)
  })
})

describe('runTool', () => {
  it('always sends p_as null, whatever the model puts in', async () => {
    const calls: Call[] = []
    await runTool(tc('find_clients', { company: 'pupik', query: 'KSP', p_as: 'someone' }), fakeRpc({ search_purchase_clients: [] }, calls))
    expect(calls).toEqual([{ fn: 'search_purchase_clients', args: { p_company: 'pupik', p_query: 'KSP', p_as: null } }])
  })

  it('turns a null answer into noAccess, not an empty result', async () => {
    const r = await runTool(tc('client_card', { company: 'pupik', client_id: '123' }), fakeRpc({}))
    expect(JSON.parse(r.content).noAccess).toBe(true)
    expect(r.isError).toBe(false)
  })

  it('rejects an unknown company without calling the database', async () => {
    const calls: Call[] = []
    const r = await runTool(tc('sales_summary', { company: 'acme', from: '2026-01-01', to: '2026-01-31', group: 'total' }), fakeRpc({}, calls))
    expect(r.isError).toBe(true)
    expect(calls).toHaveLength(0)
  })

  it('passes sales_summary arguments through', async () => {
    const calls: Call[] = []
    await runTool(tc('sales_summary', { company: 'mt', from: '2026-01-01', to: '2026-03-31', group: 'brand', limit: 5 }),
      fakeRpc({ ai_sales_summary: { totals: {} } }, calls))
    expect(calls[0]).toEqual({ fn: 'ai_sales_summary', args: { p_company: 'mt', p_from: '2026-01-01', p_to: '2026-03-31', p_group: 'brand', p_limit: 5 } })
  })

  it('last_price asks for one client and one item and never leaks p_as', async () => {
    const calls: Call[] = []
    await runTool(tc('last_price', { company: 'pupik', sku: 'VTHH-00001', client_id: '2123512', p_as: 'x' }), fakeRpc({ ai_item_lines: { lines: [] } }, calls))
    expect(calls).toEqual([{ fn: 'ai_item_lines', args: { p_company: 'pupik', p_sku: 'VTHH-00001', p_client_id: '2123512', p_kind: 'invoices', p_limit: 5 } }])
  })

  it('item_recent_lines never filters by client and defaults to invoices', async () => {
    const calls: Call[] = []
    await runTool(tc('item_recent_lines', { company: 'pupik', sku: 'VTHH-00001', kind: 'orders', limit: 3, client_id: '1' }), fakeRpc({ ai_item_lines: { lines: [] } }, calls))
    expect(calls[0].args).toEqual({ p_company: 'pupik', p_sku: 'VTHH-00001', p_client_id: null, p_kind: 'orders', p_limit: 3 })
  })

  it('find_documents passes empty filters as null and reports noAccess on null', async () => {
    const calls: Call[] = []
    const r = await runTool(tc('find_documents', { company: 'pupik', doc: '3344' }), fakeRpc({}, calls))
    expect(calls[0].args).toEqual({ p_company: 'pupik', p_kind: 'orders', p_doc: '3344', p_client_id: null, p_from: null, p_to: null, p_limit: 15 })
    expect(JSON.parse(r.content).noAccess).toBe(true)
  })

  it('returns a database error as an error result instead of throwing', async () => {
    const r = await runTool(tc('yearly_overview', { company: 'pupik' }), fakeRpc({ get_yearly_overview: new Error('timeout') }))
    expect(r.isError).toBe(true)
    expect(r.content).toContain('timeout')
  })

  it('slow_stock sends defaults, ranks by stock, and a null answer means no access', async () => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
    const rpc: Rpc = async (fn, args) => { calls.push({ fn, args }); return { data: null, error: null } }
    const r = await runTool(tc('slow_stock', { company: 'pupik' }), rpc)
    expect(calls[0].fn).toBe('ai_slow_stock')
    expect(calls[0].args).toMatchObject({ p_company: 'pupik', p_min_stock: 20, p_min_cover_months: 12, p_sort: 'stock', p_supplier: null })
    expect(JSON.parse(r.content).noAccess).toBe(true)
  })

  it('digests passes kind, period and scope, sorts by change by default, and a null answer means no access', async () => {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
    const rpc: Rpc = async (fn, args) => { calls.push({ fn, args }); return { data: null, error: null } }
    const r = await runTool(tc('digests', { company: 'pupik', kind: 'brand_vs_last_year', period: 'mtd', scope: 'vtech' }), rpc)
    expect(calls[0].fn).toBe('ai_digests')
    expect(calls[0].args).toMatchObject({ p_company: 'pupik', p_kind: 'brand_vs_last_year', p_period: 'mtd', p_scope: 'vtech', p_sort: 'change', p_limit: 25 })
    expect(JSON.parse(r.content).noAccess).toBe(true)
  })

  it('order_item keeps only the useful fields and explains an unlisted item', async () => {
    const r1 = await runTool(tc('order_item', { company: 'pupik', sku: 'X' }), fakeRpc({ get_order_item: { row: { sku: 'X', order_qty: 12.3456, hidden: false, ly_ok: true } } }))
    expect(JSON.parse(r1.content)).toEqual({ sku: 'X', order_qty: 12.35 })
    const r2 = await runTool(tc('order_item', { company: 'pupik', sku: 'X' }), fakeRpc({ get_order_item: { row: null } }))
    expect(JSON.parse(r2.content).notListed).toBe(true)
  })

  it('cuts very long answers', async () => {
    const hits = Array.from({ length: 15 }, (_, i) => ({ id: String(i), name: 'x'.repeat(3000) }))
    const r = await runTool(tc('find_items', { company: 'pupik', query: 'ab' }), fakeRpc({ search_purchase_items: hits }))
    expect(r.content.length).toBeLessThan(20_100)
    expect(r.content).toContain('[cut')
  })
})

describe('trimming', () => {
  it('rounds numbers to 2 decimals', () => {
    expect(roundDeep({ a: 1.23456, b: [2, 3.999], c: 'x' })).toEqual({ a: 1.23, b: [2, 4], c: 'x' })
  })
  it('drops the daily stock series from the item card and keeps recent months', () => {
    const months = Array.from({ length: 40 }, (_, i) => ({ y: 2023, m: i }))
    const t = trimItemCard({ stockDaily: [1, 2], months, moves: Array(30).fill({}) })!
    expect('stockDaily' in t).toBe(false)
    expect(t.months).toHaveLength(24)
    expect(t.months![23]).toEqual({ y: 2023, m: 39 })
    expect(t.moves).toHaveLength(10)
  })
  it('keeps the top brands of each year', () => {
    const brandSales = [2025, 2026].flatMap(year => Array.from({ length: 12 }, (_, i) => ({ year, brand: `b${i}`, net: i })))
    const t = trimYearly({ brandSales, brandImports: [] }, 3)!
    expect(t.brandSales).toHaveLength(6)
    expect((t.brandSales as Array<{ net: number }>).slice(0, 3).map(b => b.net)).toEqual([11, 10, 9])
  })
})

describe('customer_debt', () => {
  it('passes filters through and never sends view-as', async () => {
    const calls: Call[] = []
    await runTool(tc('customer_debt', { company: 'pupik', client: ' KSP ', agent: '7', limit: 5, p_as: 'x' }),
      fakeRpc({ ai_customer_debt: { total: 1 } }, calls))
    expect(calls).toEqual([{ fn: 'ai_customer_debt', args: { p_company: 'pupik', p_client: 'KSP', p_agent: '7', p_limit: 5 } }])
  })

  it('uses empty filters and 20 rows by default', async () => {
    const calls: Call[] = []
    await runTool(tc('customer_debt', { company: 'mt' }), fakeRpc({ ai_customer_debt: { total: 1 } }, calls))
    expect(calls[0].args).toEqual({ p_company: 'mt', p_client: null, p_agent: null, p_limit: 20 })
  })

  it('reports no access instead of an empty debt', async () => {
    const r = await runTool(tc('customer_debt', { company: 'pupik' }), fakeRpc({}))
    expect(JSON.parse(r.content).noAccess).toBe(true)
  })

  it('marks Grow debt as old data from an inactive company', async () => {
    const r = await runTool(tc('customer_debt', { company: 'grow' }), fakeRpc({ ai_customer_debt: { total: 1 } }))
    expect(JSON.parse(r.content).warning).toMatch(/no longer active/)
  })
})
