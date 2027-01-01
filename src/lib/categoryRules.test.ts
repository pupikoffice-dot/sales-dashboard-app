import { describe, expect, it } from 'vitest'
import {
  EMPTY_CATEGORY_RULES,
  INQUIRY_HEADERS,
  NUMBERS_HEADERS,
  buildInquirySheets,
  buttonCounts,
  formatStockTime,
  withoutCompanies,
  maskCategoryRulesForPreview,
  parseCategoryRules,
  parseInquiryUpload,
} from './categoryRules'
import { parseCategoryControl } from './categoryControl'

const payload = {
  rulesCompanies: ['mt'],
  canWrite: true,
  canApprove: true,
  stockSnapshot: '2026-12-28T06:00:00Z',
  update: [{ id: '5', co: 'mt', sku: 'U1', name: 'Up', wms: '12', code: '91', category: 'BLOCKED', from: null, source: 'low_stock', createdAt: null, lastStockAt: null }],
  proposals: [{ id: 6, co: 'mt', sku: 'P1', name: 'Prop', wms: 30, code: '5', category: 'TOYS', from: 'BLOCKED', source: 'history' }],
  removals: [{ id: 7, co: 'mt', sku: 'R1', name: 'Rem', wms: 0, code: null, category: '', from: 'TOYS', source: 'no_stock', lastStockAt: '2026-11-01T00:00:00Z' }],
  inquiry: [{ co: 'mt', sku: 'I1', name: 'Ask', wms: '25', oldCategory: ' ' }],
  numbers: [{ co: 'mt', code: 5, name: 'TOYS' }],
  keeps: [{ id: '3', co: 'mt', table: 'exemption', kind: 'both', match: 'prefix', value: 'DFZ', note: '', createdAt: null, by: null },
    { id: 4, co: 'mt', table: 'mark', kind: 'presale', match: 'item', value: 'S1', by: 'Dana' }],
}

describe('parseCategoryRules', () => {
  it('turns junk into an empty, read-only result', () => {
    expect(parseCategoryRules(null)).toEqual(EMPTY_CATEGORY_RULES)
    expect(parseCategoryRules('x')).toEqual(EMPTY_CATEGORY_RULES)
    expect(parseCategoryRules({ update: 'x', canWrite: 'yes' })).toEqual(EMPTY_CATEGORY_RULES)
  })
  it('normalises numbers, blanks and kinds', () => {
    const d = parseCategoryRules(payload)
    expect(d.rulesCompanies).toEqual(['mt'])
    expect(d.update[0]).toMatchObject({ id: 5, wms: 12, code: '91', from: null, source: 'low_stock' })
    expect(d.removals[0]).toMatchObject({ code: null, category: '', from: 'TOYS', lastStockAt: '2026-11-01T00:00:00Z' })
    expect(d.proposals[0].lastStockAt).toBeNull()
    expect(d.inquiry[0]).toEqual({ co: 'mt', sku: 'I1', name: 'Ask', wms: 25, oldCategory: null })
    expect(d.numbers[0].code).toBe('5')
    expect(d.keeps.map(k => [k.id, k.table, k.kind, k.match])).toEqual([[3, 'exemption', 'both', 'prefix'], [4, 'mark', 'presale', 'item']])
  })
})

describe('maskCategoryRulesForPreview', () => {
  const d = parseCategoryRules(payload)
  it('removes write buttons and other companies', () => {
    const none = maskCategoryRulesForPreview(d, ['pupik'])
    expect(none).toEqual({ ...EMPTY_CATEGORY_RULES, stockSnapshot: d.stockSnapshot })
    const mine = maskCategoryRulesForPreview(d, ['mt'])
    expect(mine.canWrite).toBe(false)
    expect(mine.canApprove).toBe(false)
    expect(mine.update).toHaveLength(1)
    expect(mine.keeps).toHaveLength(2)
  })
})

describe('parseInquiryUpload', () => {
  it('reads numeric and padded cells as text', () => {
    const r = parseInquiryUpload([[...INQUIRY_HEADERS], [760123456, 'x', 30, '', 5], [' ZZT-1 ', 'y', 30, '', ' 7 '], ['ZZT-2', 'z', 30, '', '']])
    expect(r.rows).toEqual([{ sku: '760123456', code: '5' }, { sku: 'ZZT-1', code: '7' }])
    expect(r.blank).toBe(1)
    expect(r.error).toBeNull()
  })
  it('reads a dropdown choice or a zero-padded number as the plain number', () => {
    const r = parseInquiryUpload([[...INQUIRY_HEADERS], ['A', '', 30, '', '04 - FUNKO- \u05d0\u05e0\u05d9\u05de\u05d4'], ['B', '', 30, '', '04'], ['C', '', 30, '', '17 - FUNKO-DC'], ['D', '', 30, '', 'toys']])
    expect(r.rows.map(x => x.code)).toEqual(['4', '4', '17', 'toys'])
  })
  it('rejects a file without the headers', () => {
    expect(parseInquiryUpload([['a', 'b']]).error).toBe('headers')
    expect(parseInquiryUpload([]).error).toBe('headers')
  })
  it('keeps duplicate rows so the server can reject conflicts', () => {
    const r = parseInquiryUpload([[...INQUIRY_HEADERS], ['A', '', 1, '', 5], ['A', '', 1, '', 6]])
    expect(r.rows).toHaveLength(2)
  })
  it('finds the columns by name and skips empty lines', () => {
    const r = parseInquiryUpload([['category number', ' Item number '], [5, 'A'], [], ['', ''], [undefined, undefined]])
    expect(r.rows).toEqual([{ sku: 'A', code: '5' }])
    expect(r.blank).toBe(0)
  })
})

describe('buildInquirySheets', () => {
  it('builds two sheets with no price columns', () => {
    const s = buildInquirySheets([{ co: 'mt', sku: '001', name: 'n', wms: 25, oldCategory: null }], [{ co: 'mt', code: '5', name: 'TOYS' }])
    expect(s.map(x => x.sheet)).toEqual(['Needs category', 'Valid categories'])
    expect(s[0].aoa).toEqual([[...INQUIRY_HEADERS], ['001', 'n', 25, '', '']])
    expect(s[1].aoa).toEqual([[...NUMBERS_HEADERS, 'Choose from list'], ['05', 'TOYS', '05 - TOYS']])
  })
  it('lists categories in number order, two digits, and offers them in the category column', () => {
    const row = (sku: string) => ({ co: 'mt', sku, name: 'n', wms: 25, oldCategory: null })
    const s = buildInquirySheets([row('A'), row('B')], [{ co: 'mt', code: '17', name: 'DC' }, { co: 'mt', code: '4', name: 'ANIME' }])
    expect(s[1].aoa.slice(1)).toEqual([['04', 'ANIME', '04 - ANIME'], ['17', 'DC', '17 - DC']])
    expect(s[0].lists).toEqual([{ ref: 'E2:E3', source: "'Valid categories'!$C$2:$C$3" }])
  })
  it('adds no dropdown when there is nothing to choose from', () => {
    expect(buildInquirySheets([], [{ co: 'mt', code: '5', name: 'TOYS' }])[0].lists).toBeUndefined()
    expect(buildInquirySheets([{ co: 'mt', sku: 'A', name: 'n', wms: 25, oldCategory: null }], [])[0].lists).toBeUndefined()
  })
  it('uses the headers the spec names', () => {
    expect([...INQUIRY_HEADERS]).toEqual(['Item number', 'Item name', 'Stock', 'Old category', 'Category number'])
    expect([...NUMBERS_HEADERS]).toEqual(['Category number', 'Category name'])
  })
})

describe('old category control beside the rules', () => {
  const old = parseCategoryControl({
    canWrite: true,
    toDecide: [{ co: 'pupik', sku: 'A' }],
    restore: [{ id: 1, co: 'pupik', sku: 'B' }, { id: 2, co: 'mt', sku: 'C' }],
    pending: [{ id: 2, co: 'mt', sku: 'C' }],
    history: [{ id: 3, co: 'mt', sku: 'D' }],
    held: [{ id: 4, co: 'mt' }],
  })
  it('leaves rules companies out and keeps the rest', () => {
    const d = withoutCompanies(old, ['mt'])
    expect(d.restore.map(r => r.co)).toEqual(['pupik'])
    expect([d.pending.length, d.history.length, d.held.length, d.toDecide.length]).toEqual([0, 0, 0, 1])
    expect(d.canWrite).toBe(true)
    expect(withoutCompanies(old, [])).toBe(old)
  })
  it('counts suggestions and updates of rules companies on the button', () => {
    const rules = parseCategoryRules(payload)
    expect(buttonCounts(old, rules, 'all')).toEqual({ toDecide: 2, restore: 2, held: 1 })
    expect(buttonCounts(old, rules, 'mt')).toEqual({ toDecide: 1, restore: 1, held: 1 })
    expect(buttonCounts(old, rules, 'pupik')).toEqual({ toDecide: 1, restore: 1, held: 0 })
    expect(buttonCounts(old, undefined, 'all')).toEqual({ toDecide: 1, restore: 2, held: 1 })
  })
})

describe('formatStockTime', () => {
  it('shows local date and time, empty when unknown', () => {
    expect(formatStockTime(new Date(2026, 11, 28, 9, 5).toISOString())).toBe('28/12/2026 09:05')
    expect(formatStockTime(null)).toBe('')
    expect(formatStockTime('nonsense')).toBe('')
  })
})
