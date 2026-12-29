import { describe, expect, it } from 'vitest'
import { computeSupplierMonthlyMatrix } from './supplierMetrics'
import type { SalesRow } from '../types/dashboard'

const row = (company: string, year: number, month: number, cash: number, supplier = 'Funko'): SalesRow =>
  ({ company, year, month, cash, supplier }) as unknown as SalesRow

const ctx = { curYear: 2026, curMonth: 12 }

describe('computeSupplierMonthlyMatrix previous year', () => {
  it('totals the previous calendar year and its monthly average', () => {
    const m = computeSupplierMonthlyMatrix(
      [row('mt', 2026, 1, 8000), row('mt', 2025, 1, 3000), row('mt', 2025, 12, 9000), row('mt', 2024, 12, 999)],
      'mt',
      ctx,
    )!
    expect(m.suppliers[0].total).toBe(8000)
    expect(m.suppliers[0].prevTotal).toBe(12000)
    expect(m.suppliers[0].prevAvg).toBe(1000)
    expect(m.grandPrevTotal).toBe(12000)
    expect(m.grandPrevAvg).toBe(1000)
    expect(m.prevYear).toBe(2025)
    expect(m.prevYears).toEqual([2025])
  })

  it('moves to the next calendar year in January, although the 12 months overlap it', () => {
    const m = computeSupplierMonthlyMatrix(
      [row('mt', 2026, 1, 700), row('mt', 2026, 6, 8000), row('mt', 2027, 1, 100), row('mt', 2025, 6, 55)],
      'mt',
      { curYear: 2027, curMonth: 1 },
    )!
    expect(m.prevYear).toBe(2026)
    expect(m.suppliers[0].total).toBe(8100) // Feb 26 - Jan 27
    expect(m.suppliers[0].prevTotal).toBe(8700) // Jan - Dec 26
  })

  it('compares the average with the same 12 months a year earlier, not the calendar year', () => {
    const m = computeSupplierMonthlyMatrix(
      [row('mt', 2026, 1, 700), row('mt', 2026, 6, 8000), row('mt', 2027, 1, 100), row('mt', 2025, 6, 1100), row('mt', 2025, 1, 999)],
      'mt',
      { curYear: 2027, curMonth: 1 },
    )!
    // the window Feb 26 - Jan 27 is compared with Feb 25 - Jan 26; the column stays Jan - Dec 26
    expect(m.suppliers[0].prevTotal).toBe(8700)
    expect(m.suppliers[0].prevAvg).toBe(150)
    expect(m.grandPrevAvg).toBe(150)
    expect(m.prevYears).toEqual([2025, 2026])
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
