import { supabase } from './supabase'
import type { ItemCardClient } from './purchaseCards'

export interface BrandRow {
  brand: string
  items: number
  cash12: number | null
  stock: number
}

interface Cover { cost: number | null; covered: number | null }
interface Period { qty: number; cash: number; clients: number }

export interface BrandCard {
  /** true when sales figures cover only the user's own clients (agent-limited user); open orders are then left out */
  scoped: boolean
  showCost: boolean
  brand: string
  items: number
  itemsInStock: number
  stock: number
  stockValue: number | null
  stockNoCost: number | null
  sold12: number
  returned12: number
  sold3: number
  cash12: number
  cost12: number | null
  covered12: number | null
  clients12: number
  last: string | null
  vs: { year: number; throughMonth: number; cy: Period; ly: Period } | null
  months: Array<{ y: number; m: number; sold: number; returned: number; cash: number } & Cover>
  topItems: Array<{ sku: string; name: string; qty: number; cash: number; stock: number } & Cover>
  topClients: Array<ItemCardClient & Cover>
  stopped: Array<ItemCardClient & Cover>
  orderTotals: Array<{ kind: 'B2' | 'B6'; lines: number; qty: number }>
  orders: Array<{ kind: 'B2' | 'B6'; doc: string | null; sku: string; name: string | null; qty: number; date: string | null; price: number | null; currency: string | null }>
}

/** Brands whose name holds the typed text; the database already orders them by sales. */
export function matchBrands(rows: BrandRow[], query: string): BrandRow[] {
  const q = query.trim().toLowerCase()
  return q ? rows.filter(r => r.brand.toLowerCase().includes(q)) : rows
}

export async function fetchBrandList(company: string, asUser?: string | null): Promise<BrandRow[]> {
  const { data, error } = await supabase.rpc('get_brand_list' as never, { p_company: company, p_as: asUser ?? null } as never)
  if (error) throw error
  return (data ?? []) as unknown as BrandRow[]
}

export async function fetchBrandCard(company: string, brand: string, asUser?: string | null): Promise<BrandCard | null> {
  const { data, error } = await supabase.rpc('get_brand_card' as never, { p_company: company, p_brand: brand, p_as: asUser ?? null } as never)
  if (error) throw error
  return (data ?? null) as unknown as BrandCard | null
}
