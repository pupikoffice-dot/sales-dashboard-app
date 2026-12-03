import { describe, expect, it } from 'vitest'
import { reasonsOfCompany, type ReturnReasonRow } from './returnReasons'

const row = (company: string, code: string): ReturnReasonRow => ({
  company, code, name: `r${code}`, line_count: 0, counts_as_return: null, first_seen: null, last_seen: null,
})

describe('reasonsOfCompany', () => {
  it('keeps one company and sorts by reason number, not as text', () => {
    const rows = [row('pupik', '100'), row('mt', '1'), row('pupik', '25'), row('pupik', '5'), row('pupik', 'x')]
    expect(reasonsOfCompany(rows, 'pupik').map(r => r.code)).toEqual(['5', '25', '100', 'x'])
    expect(reasonsOfCompany(rows, 'gold')).toEqual([])
  })
})
