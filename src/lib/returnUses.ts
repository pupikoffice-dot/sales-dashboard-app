/**
 * Admin > Return reasons > "Uses of returns": which return reasons count as a return in which place of the dashboard.
 * The numbers are computed in the database (pf_for_use / return_line_counts); this file only reads and saves the settings
 * and holds the small pure rules the table needs. Settings are per company and per place; a place with no saved choice
 * follows the global rule of the reason (default: counts as a return).
 */
import { supabase } from './supabase'

export type UseStatus = 'wired' | 'unaffected' | 'not_controlled'

export interface ReturnUse {
  use_id: string
  status: UseStatus
  label_en: string
  label_he: string
  where_en: string
  where_he: string
  note_en: string | null
  note_he: string | null
}

export interface ReturnReason {
  /** '' = credit lines with no reason on file */
  code: string
  text: string | null
  /** what the global rule says (a reason with no rule counts as a return) */
  defaultCounts: boolean
  cash: number
}

export interface UseSetting {
  company: string
  use: string
  code: string
  counts: boolean
}

export interface UseLogRow {
  at: string
  company: string
  use: string
  code: string
  old: boolean | null
  new: boolean
  by: string | null
}

export interface ReturnUsesAdmin {
  uses: ReturnUse[]
  reasons: Record<string, ReturnReason[]>
  settings: UseSetting[]
  log: UseLogRow[]
}

const EMPTY: ReturnUsesAdmin = { uses: [], reasons: {}, settings: [], log: [] }

/** Tolerant reader for the RPC payload (null = not allowed to see it). */
export function parseReturnUses(raw: unknown): ReturnUsesAdmin {
  if (!raw || typeof raw !== 'object') return EMPTY
  const r = raw as Partial<ReturnUsesAdmin>
  return {
    uses: Array.isArray(r.uses) ? r.uses : [],
    reasons: r.reasons && typeof r.reasons === 'object' ? r.reasons : {},
    settings: Array.isArray(r.settings) ? r.settings : [],
    log: Array.isArray(r.log) ? r.log : [],
  }
}

/** Does this reason count as a return in this place? A saved choice wins, otherwise the reason's global rule. */
export function effectiveCounts(
  settings: readonly UseSetting[],
  company: string,
  use: string,
  reason: Pick<ReturnReason, 'code' | 'defaultCounts'>,
): boolean {
  const s = settings.find(x => x.company === company && x.use === use && x.code === reason.code)
  return s ? s.counts : reason.defaultCounts
}

/** How many reasons of a place differ from the default (shown in the table row). */
export function changedCount(settings: readonly UseSetting[], company: string, use: string): number {
  return settings.filter(s => s.company === company && s.use === use).length
}

export async function fetchReturnUses(): Promise<ReturnUsesAdmin> {
  const { data, error } = await supabase.rpc('get_return_uses_admin')
  if (error) throw error
  return parseReturnUses(data)
}

/** Saves one checkbox. Super admin only (checked in the database). */
export async function saveReturnUse(company: string, use: string, code: string, counts: boolean): Promise<void> {
  const { data, error } = await supabase.rpc('save_return_use_setting', {
    p_company: company,
    p_use: use,
    p_code: code,
    p_counts: counts,
  })
  if (error) throw error
  if (data === null) throw new Error('Not allowed.')
  const res = data as { ok?: boolean; error?: string }
  if (res.error) throw new Error(res.error)
}
