import { describe, expect, it } from 'vitest'
import { debtSpread } from './debtMetrics'
import type { DebtRow } from '../types/dashboard'

const row = (oldDebt: number, months: Array<[string, number]>): DebtRow =>
  ({ oldDebt, months: months.map(([label, amount]) => ({ label, amount })) }) as DebtRow

describe('debtSpread', () => {
  it('adds up one client across agents, oldest month first', () => {
    const s = debtSpread([row(10, [['Feb 2026', 200], ['Dec 2025', 50]]), row(0, [['Feb 2026', 5]])])
    expect(s).toEqual({ old: 10, months: [{ label: 'Dec 2025', amount: 50 }, { label: 'Feb 2026', amount: 205 }], total: 265 })
  })

  it('leaves out empty months but keeps credits', () => {
    const s = debtSpread([row(0, [['Jan 2026', 0], ['Mar 2026', -40]])])
    expect(s).toEqual({ old: 0, months: [{ label: 'Mar 2026', amount: -40 }], total: -40 })
  })
})
