import { describe, expect, it } from 'vitest'
import { computeSupplierMonthlyMatrix } from './supplierMetrics'
import type { SalesRow } from '../types/dashboard'

const row = (company: string, year: number, month: number, cash: number, supplier = 'Funko'): SalesRow =>
  ({ company, year, month, cash, supplier }) as unknown as SalesRow

const ctx = { curYear: 2026, curMonth: 12 }

describe('computeSupplierMonthlyMatrix previous year', () => {
  it('totals the same 12 months one year earlier', () => {
    const m = computeSupplierMonthlyMatrix(
      [row('mt', 2026, 1, 8000), row('mt', 2025, 1, 3000), row('mt', 2025, 12, 1000), row('mt', 2024, 12, 999)],
      'mt',
      ctx,
    )!
    expect(m.suppliers[0].total).toBe(8000)
    expect(m.suppliers[0].prevTotal).toBe(4000)
    expect(m.grandPrevTotal).toBe(4000)
    expect(m.prevYears).toEqual([2025])
  })

  it('moves the previous window with the current month', () => {
    const m = computeSupplierMonthlyMatrix(
      [row('mt', 2026, 6, 8000), row('mt', 2025, 3, 100), row('mt', 2025, 2, 40), row('mt', 2024, 3, 7)],
      'mt',
      { curYear: 2026, curMonth: 2 },
    )
    // window Mar 25 - Feb 26, previous Mar 24 - Feb 25
    expect(m).toBeNull()
    const n = computeSupplierMonthlyMatrix(
      [row('mt', 2025, 6, 8000), row('mt', 2025, 2, 40), row('mt', 2024, 3, 7), row('mt', 2024, 2, 5000)],
      'mt',
      { curYear: 2026, curMonth: 2 },
    )!
    expect(n.suppliers[0].prevTotal).toBe(47)
    expect(n.prevYears).toEqual([2024, 2025])
  })

  it('counts Grow with Pupik in both years', () => {
    const m = computeSupplierMonthlyMatrix(
      [row('pupik', 2026, 1, 6000), row('grow', 2026, 2, 500), row('pupik', 2025, 1, 2000), row('grow', 2025, 1, 3000)],
      'pupik',
      ctx,
    )!
    expect(m.suppliers[0].total).toBe(6500)
    expect(m.suppliers[0].prevTotal).toBe(5000)
    expect(m.inclGrow).toBe(true)
  })

  it('leaves other companies on their own sales', () => {
    const m = computeSupplierMonthlyMatrix([row('mt', 2026, 1, 6000), row('grow', 2025, 1, 3000)], 'mt', ctx)!
    expect(m.suppliers[0].prevTotal).toBe(0)
    expect(m.inclGrow).toBe(false)
  })

  it('does not claim Grow when there are no Grow rows to count', () => {
    const m = computeSupplierMonthlyMatrix([row('pupik', 2026, 1, 6000)], 'pupik', ctx)!
    expect(m.inclGrow).toBe(false)
  })
})
