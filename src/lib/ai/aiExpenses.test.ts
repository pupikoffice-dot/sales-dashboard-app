import { describe, expect, it } from 'vitest'
import { runTool, type Rpc } from '../../../supabase/functions/_shared/ai/tools.ts'

const data = {
  categories: [
    { code: 'payroll', label: 'Payroll & employee costs' },
    { code: 'vehicles', label: 'Vehicles' },
    { code: 'intercompany', label: 'Intercompany charges' },
  ],
  categories2: [{ code: 'c2_fixed', label: 'Fixed' }],
  loads: [
    { co: 'pupik', y: 2025, at: '2025-12-31T10:00:00Z' },
    { co: 'pupik', y: 2026, at: '2026-12-24T10:00:00Z' },
    { co: 'mt', y: 2026, at: '2026-12-24T10:00:00Z' },
  ],
  cards: [
    { co: 'pupik', card: '100', name: 'Salaries', cat: 'payroll', cat2: 'c2_fixed', src: 'owner' },
    { co: 'pupik', card: '200', name: 'Fuel', cat: 'vehicles', cat2: null, src: 'auto' },
    { co: 'pupik', card: '900', name: 'Charge to Monkeytime', cat: 'intercompany', cat2: null, src: 'auto' },
    { co: 'mt', card: '300', name: 'Leasing', cat: 'vehicles', cat2: null, src: 'auto' },
  ],
  lines: [
    { co: 'pupik', y: 2025, card: '100', m: { '1': 100, '2': 100, '12': 999 } },
    { co: 'pupik', y: 2026, card: '100', m: { '1': 150, '2': 150, '12': 500 } },
    { co: 'pupik', y: 2025, card: '200', m: { '1': 50 } },
    { co: 'pupik', y: 2026, card: '200', m: { '1': 20 } },
    { co: 'pupik', y: 2026, card: '900', m: { '1': 1000 } },
    { co: 'mt', y: 2026, card: '300', m: { '2': 40 } },
  ],
  revenue: [
    { co: 'pupik', y: 2026, m: { '1': 1000, '2': 1000 } },
    { co: 'mt', y: 2026, m: { '2': 500 } },
  ],
}

const rpcWith = (answer: unknown, calls: string[] = []): Rpc => async fn => {
  calls.push(fn)
  return { data: answer, error: null }
}
const ask = async (input: Record<string, unknown>, scope?: string[], answer: unknown = data, calls: string[] = []) =>
  JSON.parse((await runTool({ id: 't1', name: 'expenses', input }, rpcWith(answer, calls), scope)).content)

describe('expenses', () => {
  it('reads the same data as the Expenses page and totals the finished months only, against the same months last year', async () => {
    const calls: string[] = []
    const r = await ask({ company: 'pupik', year: 2026, through_month: 2 }, undefined, data, calls)
    expect(calls).toEqual(['get_expense_data'])
    expect(r.period).toEqual({ year: 2026, fromMonth: 1, throughMonth: 2 })
    expect(r.total).toBe(1320) // 150+150+20+1000: one company keeps its intercompany card
    expect(r.previousTotal).toBe(250) // December 2025 is outside the period
    expect(r.revenue).toBe(2000)
    expect(r.pctOfRevenue).toBe(66)
  })

  it('answers for one month or a range of months, against the same months last year', async () => {
    const one = await ask({ company: 'pupik', year: 2026, from_month: 2, through_month: 2 })
    expect(one.period).toEqual({ year: 2026, fromMonth: 2, throughMonth: 2 })
    expect(one.total).toBe(150)
    expect(one.previousTotal).toBe(100)
    expect(one.revenue).toBe(1000)
    expect(one.byMonth).toEqual([{ month: 2, amount: 150 }])
    // cards and categories with nothing in that month are not listed
    expect(one.cards.map((c: { card: string }) => c.card)).toEqual(['100'])
    expect(one.categories.map((c: { category: string; amount: number }) => [c.category, c.amount])).toEqual([['Payroll & employee costs', 150]])

    const vehicles = await ask({ company: 'group', year: 2026, from_month: 2, through_month: 2, category: 'vehicles' })
    expect(vehicles.total).toBe(40)
    expect(vehicles.previousTotal).toBe(0)
  })

  it('a start month after the last finished month reads that month, and a month with no file data is not zero', async () => {
    const r = await ask({ company: 'pupik', year: 2026, from_month: 12 })
    expect(r.period).toEqual({ year: 2026, fromMonth: 12, throughMonth: 12 })
    expect(r.total).toBe(500)
    const none = await ask({ company: 'mt', year: 2026, from_month: 10, through_month: 10 })
    expect(none.noData).toBe(true)
    expect(none.total).toBeUndefined()
  })

  it('names the comparison period and splits a group answer by company', async () => {
    const r = await ask({ company: 'group', year: 2026, from_month: 2, through_month: 2 })
    expect(r.previousPeriod).toEqual({ year: 2025, fromMonth: 2, throughMonth: 2 })
    expect(r.byCompany).toEqual([{ company: 'pupik', amount: 150, previous: 100 }, { company: 'mt', amount: 40, previous: 0 }])
    expect((await ask({ company: 'pupik', year: 2026, through_month: 2 })).byCompany).toBeUndefined()
  })

  it('leaves intercompany out of the group total', async () => {
    const r = await ask({ company: 'group', year: 2026, through_month: 2 })
    expect(r.total).toBe(360)
    expect(r.categories.map((c: { category: string }) => c.category)).not.toContain('Intercompany charges')
  })

  it('filters by category name and lists the cards behind it', async () => {
    const r = await ask({ company: 'group', year: 2026, through_month: 2, category: 'vehic' })
    expect(r.total).toBe(60)
    expect(r.previousTotal).toBe(50)
    expect(r.cards.map((c: { name: string }) => c.name)).toEqual(['Leasing', 'Fuel'])
  })

  it('finds a card by number or name and can rank by increase', async () => {
    expect((await ask({ company: 'pupik', year: 2026, through_month: 2, card: 'salar' })).total).toBe(300)
    expect((await ask({ company: 'pupik', year: 2026, through_month: 2, card: '200' })).total).toBe(20)
    const r = await ask({ company: 'pupik', year: 2026, through_month: 2, sort: 'increase' })
    expect(r.cards[0]).toMatchObject({ card: '900', increase: 1000 })
    expect(r.cards.at(-1)).toMatchObject({ card: '200', increase: -30 })
  })

  it('says no match instead of zero', async () => {
    const r = await ask({ company: 'pupik', year: 2026, category: 'rent' })
    expect(r.noMatch).toBe(true)
    expect(r.total).toBeUndefined()
  })

  it('says not available for Goldbug, Grow and a year that is not loaded', async () => {
    expect((await ask({ company: 'gold' })).noData).toBe(true)
    expect((await ask({ company: 'grow' })).noData).toBe(true)
    expect((await ask({ company: 'pupik', year: 2019 })).noData).toBe(true)
  })

  it('a null answer (not a super admin) means no access', async () => {
    expect((await ask({ company: 'pupik' }, undefined, null)).noAccess).toBe(true)
  })

  it('respects the companies the user ticked', async () => {
    const calls: string[] = []
    expect((await ask({ company: 'mt' }, ['pupik'], data, calls)).error).toMatch(/limited/)
    expect((await ask({ company: 'group' }, ['pupik'], data, calls)).error).toMatch(/limited/)
    expect((await ask({ company: 'baloo' }, ['pupik'], data, calls)).error).toMatch(/limited/)
    expect(calls).toEqual([])
  })
})
