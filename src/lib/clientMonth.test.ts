import { describe, expect, it } from 'vitest'
import { stockToShow, summarizeClientMonth, type ClientMonthData, type ClientMonthItem } from './clientMonth'

const item = (over: Partial<ClientMonthItem>): ClientMonthItem => ({
  sku: 'A-1', name: 'Item', brand: 'Funko', other: false, cur: 0, curQty: 0, ly: 0, usualByNow: 0, usualMonth: 0,
  prevDates: 0, firstPrev: null, lastPrev: null, orderedQty: 0, orderedCash: 0, sentQty: 0, sentCash: 0, ...over,
})
const data = (items: ClientMonthItem[], today = '2026-12-29'): ClientMonthData => ({ today, dataThrough: today, months: 12, items })
/** Bought three times, about every 30 days, last on 1 October: overdue at the end of December. */
const regular = { prevDates: 3, firstPrev: '2026-08-02', lastPrev: '2026-10-01', usualMonth: 100 }

describe('stockToShow', () => {
  it('shows the company own free stock when it has any', () => {
    expect(stockToShow('pupik', { stock: 7, stockMt: 3 })).toEqual({ kind: 'own', qty: 7 })
    expect(stockToShow('mt', { stock: 7 })).toEqual({ kind: 'own', qty: 7 })
  })
  it('for Pupik, names Monkeytime stock when Pupik itself has none', () => {
    expect(stockToShow('pupik', { stock: 0, stockMt: 12 })).toEqual({ kind: 'mt', qty: 12 })
  })
  it('says none only when every warehouse the item could ship from is known to be empty', () => {
    expect(stockToShow('pupik', { stock: 0, stockMt: 0 })).toEqual({ kind: 'none' })
    expect(stockToShow('mt', { stock: 0, stockMt: null })).toEqual({ kind: 'none' })
  })
  it('says unknown for a user who may not see Monkeytime stock, or without a stock figure', () => {
    expect(stockToShow('pupik', { stock: 0, stockMt: null })).toEqual({ kind: 'unknown' })
    expect(stockToShow('mt', {})).toEqual({ kind: 'unknown' })
  })
})

describe('summarizeClientMonth', () => {
  it('totals the month against last year, the usual pace and the usual month', () => {
    const s = summarizeClientMonth(data([
      item({ cur: 500, ly: 300, usualByNow: 200, usualMonth: 250 }),
      item({ sku: '104', other: true, cur: -50, ly: -10, usualByNow: -5, usualMonth: -5 }),
    ]), 'mt')
    expect([s.cur, s.ly, s.usualByNow, s.usualMonth]).toEqual([450, 290, 195, 245])
  })

  it('orders brands by how far they are from the usual pace, without the number codes', () => {
    const s = summarizeClientMonth(data([
      item({ brand: 'Funko', cur: 100, usualByNow: 90 }),
      item({ sku: 'B-1', brand: 'Lego', cur: 0, usualByNow: 400 }),
      item({ sku: 'B-2', brand: 'Lego', cur: 50, usualByNow: 0 }),
      item({ sku: '104', brand: 'Other', other: true, cur: -900 }),
    ]), 'mt')
    expect(s.brands.map(b => [b.brand, b.diff])).toEqual([['Lego', -350], ['Funko', 10]])
  })

  it('lists items bought now that were not bought in the last 12 months', () => {
    const s = summarizeClientMonth(data([
      item({ sku: 'N-1', cur: 80, curQty: 4 }),
      item({ sku: 'O-1', cur: 90, curQty: 3, ...regular }),
      item({ sku: '104', other: true, cur: 70, curQty: 1 }),
    ]), 'mt')
    expect(s.newItems.map(i => i.sku)).toEqual(['N-1'])
  })

  it('flags a regular item only when it is past its own buying rhythm', () => {
    const s = summarizeClientMonth(data([
      item({ sku: 'DUE', ...regular }),
      // every 30 days, last bought 20 days ago: not due yet
      item({ sku: 'EARLY', ...regular, firstPrev: '2026-10-10', lastPrev: '2026-12-09' }),
      // every 30 days, nothing for eight months: stopped long ago, the card lists it elsewhere
      item({ sku: 'GONE', ...regular, firstPrev: '2026-02-01', lastPrev: '2026-04-02' }),
      item({ sku: 'RARE', ...regular, prevDates: 2 }),
    ]), 'mt')
    expect(s.overdue.map(i => [i.sku, i.everyDays, i.daysSince])).toEqual([['DUE', 30, 89]])
  })

  it('lists only missed items that can be sold, and counts those out of stock', () => {
    const items = [
      // eight out-of-stock items with the biggest sales must not push the sellable ones off the list
      ...Array.from({ length: 8 }, (_, n) => item({ sku: `OUT-${n}`, ...regular, usualMonth: 500, stock: 0, stockMt: 0 })),
      item({ sku: 'OWN', ...regular, stock: 5, stockMt: 0 }),
      item({ sku: 'MT', ...regular, stock: 0, stockMt: 4 }),
      item({ sku: 'UNKNOWN', ...regular, stock: 0, stockMt: null }),
    ]
    const s = summarizeClientMonth(data(items), 'pupik')
    expect(s.overdue.map(i => i.sku).sort()).toEqual(['MT', 'OWN', 'UNKNOWN'])
    expect(s.outOfStock).toBe(8)
  })

  it('does not call an item missed when it is already bought, ordered or sent', () => {
    const s = summarizeClientMonth(data([
      item({ sku: 'BOUGHT', ...regular, cur: 10, curQty: 1 }),
      item({ sku: 'ORDERED', ...regular, orderedQty: 5, orderedCash: 200 }),
      item({ sku: 'SENT', ...regular, sentQty: 5, sentCash: 200 }),
    ]), 'mt')
    expect(s.overdue).toEqual([])
    expect(s.waiting.map(i => i.sku)).toEqual(['ORDERED'])
    expect([s.orderedCash, s.sentCash]).toEqual([200, 200])
  })
})
