/** Admin -> Return reasons: the catalogue of return-document reasons per company (from ERP report 897 / 855, columns P and Q). */
import { supabase } from './supabase'
import type { LogicalCompany } from '../types/dashboard'

export interface ReturnReasonRow {
  company: string
  code: string
  name: string
  /** how many 855 lines in the data carry this reason */
  line_count: number
  /** the owner's setting from the "uses" table; null = no rule yet (counts as a return by default). Read-only here. */
  counts_as_return: boolean | null
  first_seen: string | null
  last_seen: string | null
}

/** Only Pupik's report 897 has the reason columns; the others show an empty table with a note. */
export const COMPANIES_WITH_REASONS: LogicalCompany[] = ['pupik']

export async function listReturnReasons(): Promise<ReturnReasonRow[]> {
  const { data, error } = await supabase.rpc('get_return_reason_catalog')
  if (error) throw error
  return (data ?? []) as ReturnReasonRow[]
}

/** One company's reasons, sorted by reason number (numbers first, then any non-numeric code). */
export function reasonsOfCompany(rows: ReturnReasonRow[], company: string): ReturnReasonRow[] {
  const num = (c: string) => (/^\d+$/.test(c) ? Number(c) : Number.POSITIVE_INFINITY)
  return rows
    .filter(r => r.company === company)
    .sort((a, b) => num(a.code) - num(b.code) || a.code.localeCompare(b.code))
}
