// Monkeytime warehouse 002 (goods held for the next product list). Admin and super_admin only: the database
// refuses everyone else (RLS). Never feed these figures into stock totals, orders or agent pages.
import { supabase } from './supabase'

export type HeldStatus = { file_modified_at: string | null; items: number; loaded_at: string }
export type HeldRow = { sku: string; description: string | null; qty_unalloc: number; qty_alloc: number }

/** untracked = no held warehouse is loaded for this company; none = no current file (show no rows); empty = it holds nothing. */
export function heldView(status: HeldStatus | null): 'untracked' | 'none' | 'empty' | 'list' {
  if (!status) return 'untracked'
  if (!status.file_modified_at) return 'none'
  return status.items ? 'list' : 'empty'
}

export async function fetchHeldStock(company: string): Promise<{ status: HeldStatus | null; rows: HeldRow[] }> {
  const head = await supabase.from('held_stock_status').select('file_modified_at, items, loaded_at').eq('company', company).maybeSingle()
  if (head.error) throw head.error
  const rows: HeldRow[] = []
  for (let from = 0; ; from += 1000) {
    const page = await supabase.from('held_stock').select('sku, description, qty_unalloc, qty_alloc')
      .eq('company', company).order('sku').range(from, from + 999)
    if (page.error) throw page.error
    rows.push(...(page.data as HeldRow[]))
    if (page.data.length < 1000) break
  }
  return { status: head.data as HeldStatus | null, rows }
}
