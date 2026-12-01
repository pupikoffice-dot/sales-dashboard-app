import { describe, expect, it } from 'vitest'
import { computeMarginMeters, computeMonthlyMeters, computePeriodMeters, withGrow } from './periodMeters'
import type { SalesRow } from '../types/dashboard'

const row = (company: string, date: string, cash: number): SalesRow =>
  ({ company, date, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), cash }) as unknown as SalesRow

describe('computePeriodMeters', () => {
  const rows = [
    // last year: Q4 = 100 (Oct) + 100 (Nov 10) + 100 (Nov 25) + 200 (Dec); Q1 = 300
    row('pupik', '2025-01-15', 300),
    row('pupik', '2025-10-05', 100),
    row('pupik', '2025-11-10', 100),
    row('pupik', '2025-11-25', 100),
    row('pupik', '2025-12-20', 200),
    // another company, must be ignored
    row('mt', '2025-11-10', 9999),
    // this year
    row('pupik', '2026-01-10', 400),
    row('pupik', '2026-10-02', 150),
    row('pupik', '2026-11-12', 50),
  ]
  const m = computePeriodMeters(rows, new Set(['pupik']), '2026-11-16')

  it('year: goal is last year in full, done is this year so far', () => {
    expect(m.year.goal).toBe(800)
    expect(m.year.done).toBe(600)
    expect(m.year.pct).toBe(75)
    expect(m.year.gap).toBe(200)
  })
  it('year pace marker is last year up to the same day (Nov 16)', () => {
    expect(m.year.lyToDate).toBe(500) // Jan 300 + Oct 100 + Nov 10 100; Nov 25 and Dec are after the 16th
    expect(m.year.pacePct).toBe(62.5)
  })
  it('quarter: only the current quarter (Oct-Dec)', () => {
    expect(m.quarterNo).toBe(4)
    expect(m.quarter.goal).toBe(500)
    expect(m.quarter.done).toBe(200)
    expect(m.quarter.pct).toBe(40)
    expect(m.quarter.gap).toBe(300)
    expect(m.quarter.lyToDate).toBe(200)
  })
  it('gap goes negative once the goal is passed; no goal gives null pct', () => {
    const over = computePeriodMeters([row('pupik', '2025-02-01', 100), row('pupik', '2026-02-01', 130)], new Set(['pupik']), '2026-11-16')
    expect(over.year.gap).toBe(-30)
    const none = computePeriodMeters([row('pupik', '2026-02-01', 130)], new Set(['pupik']), '2026-11-16')
    expect(none.year.pct).toBeNull()
  })
})

describe('computeMarginMeters', () => {
  const mm = (year: number, month: number, covered: number, cost: number) => ({ year, month, covered, cost })
  const months = [
    mm(2025, 1, 1000, 700), // 300
    mm(2025, 10, 1000, 800), // 200
    mm(2025, 11, 1000, 900), // 100
    mm(2025, 12, 1000, 800), // 200
    mm(2026, 1, 2000, 1500), // 500
    mm(2026, 11, 500, 400), // 100
  ]
  const m = computeMarginMeters(months, '2026-11-15')
  it('year goal, done, gap', () => {
    expect(m.year.goal).toBe(800)
    expect(m.year.done).toBe(600)
    expect(m.year.gap).toBe(200)
  })
  it('quarter and pro-rata pace for the current month', () => {
    expect(m.quarter.goal).toBe(500)
    expect(m.quarter.done).toBe(100)
    // Jan 300 + Oct 200 + half of Nov 100 (15 of 30 days)
    expect(m.year.lyToDate).toBe(550)
  })
})

describe('withGrow', () => {
  it('adds grow wherever pupik is measured, once', () => {
    expect(withGrow(['pupik'])).toEqual(['pupik', 'grow'])
    expect(withGrow(['pupik', 'mt'])).toEqual(['pupik', 'mt', 'grow'])
    expect(withGrow(['pupik', 'grow'])).toEqual(['pupik', 'grow'])
    expect(withGrow(['mt', 'gold'])).toEqual(['mt', 'gold'])
  })
  it('last year includes grow, this year is pupik plus whatever grow still has', () => {
    const r = (company: string, date: string, cash: number) =>
      ({ company, date, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), cash }) as never
    const rows = [r('pupik', '2025-03-01', 100), r('grow', '2025-03-01', 50), r('pupik', '2026-03-01', 120)]
    const m = computePeriodMeters(rows, new Set(withGrow(['pupik'])), '2026-11-16')
    expect(m.year.goal).toBe(150)
    expect(m.year.done).toBe(120)
  })
})

describe('computeMonthlyMeters', () => {
  // Client card: net sales per month only. Pace = last year's whole months before today's month + day share of this month.
  const months = [
    { year: 2025, month: 1, value: 300 },
    { year: 2025, month: 10, value: 100 },
    { year: 2025, month: 11, value: 200 },
    { year: 2025, month: 12, value: 200 },
    { year: 2026, month: 1, value: 400 },
    { year: 2026, month: 10, value: 150 },
    { year: 2026, month: 11, value: 50 },
  ]
  const m = computeMonthlyMeters(months, '2026-11-15')
  it('year goal is last year in full and done is this year so far', () => {
    expect(m.year.goal).toBe(800)
    expect(m.year.done).toBe(600)
    expect(m.year.pct).toBe(75)
  })
  it('pace marker counts the same share of the current month', () => {
    // Jan 300 + Oct 100 + half of Nov (15 of 30 days) 100
    expect(m.year.lyToDate).toBe(500)
  })
  it('quarter is Q4 only', () => {
    expect(m.quarter.goal).toBe(500)
    expect(m.quarter.done).toBe(200)
  })
})
