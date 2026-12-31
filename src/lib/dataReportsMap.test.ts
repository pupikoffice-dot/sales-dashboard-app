import { describe, expect, it } from 'vitest'
import { DATA_ITEMS, ERP_REPORTS, itemsForReport, sourceCompanies } from './dataReportsMap'

describe('data reports map', () => {
  const ids = new Set(ERP_REPORTS.map(r => r.id))

  it('has no duplicate report or item ids', () => {
    expect(ids.size).toBe(ERP_REPORTS.length)
    expect(new Set(DATA_ITEMS.map(i => i.id)).size).toBe(DATA_ITEMS.length)
  })

  it('every referenced report exists in the reports list', () => {
    for (const item of DATA_ITEMS) {
      for (const s of item.sources) {
        expect(ids.has(s.report), `${item.id} uses unknown report ${s.report}`).toBe(true)
      }
    }
  })

  it('every dashboard item has at least one source', () => {
    for (const item of DATA_ITEMS) expect(item.sources.length, item.id).toBeGreaterThan(0)
  })

  it('a link never names a company the report does not have', () => {
    for (const item of DATA_ITEMS) {
      for (const s of item.sources) {
        const own = ERP_REPORTS.find(r => r.id === s.report)!.companies
        for (const c of sourceCompanies(s)) expect(own, `${item.id}/${s.report}/${c}`).toContain(c)
      }
    }
  })

  it('the Sales page lists only reports whose lines it counts', () => {
    const sales = DATA_ITEMS.find(i => i.id === 'sales_page')!
    expect(sales.sources.map(s => s.report)).toEqual(['891', '894', '855'])
    for (const id of ['854', '887', '888']) expect(itemsForReport(id), id).toEqual([])
  })

  it('the reverse map finds the items of a report', () => {
    expect(itemsForReport('891').length).toBeGreaterThan(3)
    expect(itemsForReport('nope')).toEqual([])
  })
})
