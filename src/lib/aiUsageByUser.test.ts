import { describe, expect, it } from 'vitest'
import { fmtCost, fmtTokens, pivotModels, pivotUsage } from './aiUsageByUser'

const row = (user_id: string, user_name: string, period: string, questions: number, tokens: number, cost_usd: string) => ({ user_id, user_name, period, questions, tokens, cost_usd })

describe('pivotUsage', () => {
  it('builds one row per user with all periods, sorted by total cost, and a total row', () => {
    const { users, total } = pivotUsage([
      row('a', 'Avi', 'all', 5, 1000, '0.5'), row('a', 'Avi', 'this_month', 2, 400, '0.2'),
      row('b', 'Ben', 'all', 9, 9000, '2.5'), row('b', 'Ben', 'this_month', 9, 9000, '2.5'),
    ])
    expect(users.map(u => u.name)).toEqual(['Ben', 'Avi'])
    expect(users[1].cells.last_month).toEqual({ questions: 0, tokens: 0, cost: 0 })
    expect(users[1].cells.this_month.cost).toBeCloseTo(0.2)
    expect(total.all).toEqual({ questions: 14, tokens: 10000, cost: 3 })
  })
  it('accepts numbers sent as strings and ignores unknown periods', () => {
    const { users } = pivotUsage([{ user_id: 'a', user_name: 'A', period: 'all', questions: '3', tokens: '12', cost_usd: '0.0034' }, row('a', 'A', 'decade', 1, 1, '1')])
    expect(users[0].cells.all).toEqual({ questions: 3, tokens: 12, cost: 0.0034 })
  })
})

describe('formatting', () => {
  it('shows tokens and cost compactly', () => {
    expect(fmtTokens(950)).toBe('950')
    expect(fmtTokens(28547)).toBe('28.5K')
    expect(fmtTokens(2_500_000)).toBe('2.50M')
    expect(fmtCost(0)).toBe('$0')
    expect(fmtCost(0.003472)).toBe('$0.0035')
    expect(fmtCost(12.345)).toBe('$12.35')
  })
})

describe('pivotModels', () => {
  it('groups models per user, most expensive first, with all periods', () => {
    const m = pivotModels([
      { user_id: 'a', model: 'haiku', period: 'all', calls: 10, tokens: 100, cost_usd: '0.01' },
      { user_id: 'a', model: 'opus', period: 'all', calls: '2', tokens: '900', cost_usd: '0.5' },
      { user_id: 'a', model: 'opus', period: 'decade', calls: 1, tokens: 1, cost_usd: '1' },
    ])
    expect(m.get('a')!.map(x => x.model)).toEqual(['opus', 'haiku'])
    expect(m.get('a')![0].cells.all).toEqual({ questions: 2, tokens: 900, cost: 0.5 })
    expect(m.get('a')![0].cells.this_month.cost).toBe(0)
  })
})
