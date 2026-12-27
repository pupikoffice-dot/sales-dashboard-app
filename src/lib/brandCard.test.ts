import { describe, expect, it } from 'vitest'

import { canShowModule } from '../lib/permissions'
import { MODULE_REGISTRY, NAV_EXTRAS } from '../modules/registry'
import type { DashboardAccess } from '../types/dashboard'
import { matchBrands, type BrandRow } from './brandCard'
import { pastCosts } from './itemCostHistory'

const access = (modules: string[]) => ({
  userId: 'u', modules: modules as DashboardAccess['modules'], companies: ['pupik'], agents: null, defaultModule: 'oversite', active: true,
  showItemCost: false, showClientProfit: false, hiddenSidebar: [], hiddenYears: [], thisYearOnly: false, oversiteModules: [],
}) as DashboardAccess

describe('Brand card page permission', () => {
  it('is its own grant under the Cards group tab', () => {
    expect(MODULE_REGISTRY.find(m => (m.id as string) === 'rnd_brand_card')?.group).toBe('rnd_grp_cards')
    expect(NAV_EXTRAS.find(m => m.id === 'rnd_brand_card')?.path).toBe('/rnd/brand')
    expect(canShowModule(access(['rnd_grp_cards', 'rnd_item_card']), 'rnd_brand_card' as never)).toBe(false)
    expect(canShowModule(access(['rnd_grp_cards', 'rnd_brand_card']), 'rnd_brand_card' as never)).toBe(true)
    expect(canShowModule(access(['rnd_brand_card']), 'rnd_brand_card' as never)).toBe(false)
  })
})

describe('matchBrands', () => {
  const rows: BrandRow[] = [
    { brand: 'Funko', items: 3, cash12: 9, stock: 1 },
    { brand: 'Bandai', items: 1, cash12: 5, stock: 0 },
  ]
  it('matches part of the name, ignoring case and spaces, keeping the order', () => {
    expect(matchBrands(rows, ' fun ').map(r => r.brand)).toEqual(['Funko'])
    expect(matchBrands(rows, '').map(r => r.brand)).toEqual(['Funko', 'Bandai'])
  })
})

describe('pastCosts', () => {
  const imp = { date: '2026-03-01', cost: 10, qty: 5, doc: 'A' }
  const loc = { date: '2026-05-01', cost: 12, qty: 1, doc: 'B' }
  it('lists imports and local purchases together, newest first, each marked', () => {
    expect(pastCosts({ cost: 1, history: [imp], local: [loc] })).toEqual([
      { ...loc, kind: 'local_purchase' },
      { ...imp, kind: 'import' },
    ])
  })
  it('works on an answer without local purchases, and on no answer', () => {
    expect(pastCosts({ cost: 1, history: [imp] })).toEqual([{ ...imp, kind: 'import' }])
    expect(pastCosts(null)).toEqual([])
  })
})
