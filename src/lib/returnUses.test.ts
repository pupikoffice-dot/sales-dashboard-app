import { describe, expect, it } from 'vitest'
import { changedCount, effectiveCounts, parseReturnUses, type UseSetting } from './returnUses'

const settings: UseSetting[] = [
  { company: 'pupik', use: 'client_card', code: '25', counts: false },
  { company: 'pupik', use: 'client_card', code: '', counts: false },
  { company: 'mt', use: 'item_card', code: '25', counts: true },
]

describe('effectiveCounts', () => {
  it('follows the global rule when nothing is saved', () => {
    expect(effectiveCounts([], 'pupik', 'client_card', { code: '6', defaultCounts: true })).toBe(true)
    expect(effectiveCounts([], 'pupik', 'client_card', { code: '8', defaultCounts: false })).toBe(false)
  })
  it('a saved choice wins, only for its own company and place', () => {
    const r = { code: '25', defaultCounts: true }
    expect(effectiveCounts(settings, 'pupik', 'client_card', r)).toBe(false)
    expect(effectiveCounts(settings, 'pupik', 'item_card', r)).toBe(true)
    expect(effectiveCounts(settings, 'mt', 'client_card', r)).toBe(true)
    expect(effectiveCounts(settings, 'mt', 'item_card', { code: '25', defaultCounts: false })).toBe(true)
  })
})

describe('changedCount', () => {
  it('counts saved differences of one place', () => {
    expect(changedCount(settings, 'pupik', 'client_card')).toBe(2)
    expect(changedCount(settings, 'pupik', 'yearly_overview')).toBe(0)
  })
})

describe('parseReturnUses', () => {
  it('returns an empty shape for null or junk', () => {
    expect(parseReturnUses(null)).toEqual({ uses: [], reasons: {}, settings: [], log: [] })
    expect(parseReturnUses('x').uses).toEqual([])
  })
  it('keeps well-formed parts and drops malformed ones', () => {
    const p = parseReturnUses({ uses: [{ use_id: 'a' }], reasons: { pupik: [] }, settings: 'bad' })
    expect(p.uses).toHaveLength(1)
    expect(p.settings).toEqual([])
    expect(p.reasons.pupik).toEqual([])
  })
})
