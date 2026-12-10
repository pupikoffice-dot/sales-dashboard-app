// Admin tables -> AI usage: per-user figures for five periods (from the ai_usage_by_user database function; super admins only).
import { supabase } from './supabase'

export const PERIODS = ['this_month', 'last_month', 'last_3_months', 'year', 'all'] as const
export type Period = (typeof PERIODS)[number]
export interface UsageCell { questions: number; tokens: number; cost: number }
export interface UserUsage { userId: string; name: string; cells: Record<Period, UsageCell> }
export interface UsageByUserRaw { user_id: string; user_name: string; period: string; questions: number | string; tokens: number | string; cost_usd: number | string }

const empty = (): UsageCell => ({ questions: 0, tokens: 0, cost: 0 })

/** Turns the database rows (one per user and period) into one row per user with all five periods, plus a total row. */
export function pivotUsage(rows: UsageByUserRaw[]): { users: UserUsage[]; total: Record<Period, UsageCell> } {
  const byUser = new Map<string, UserUsage>()
  const total = Object.fromEntries(PERIODS.map(p => [p, empty()])) as Record<Period, UsageCell>
  for (const r of rows) {
    if (!(PERIODS as readonly string[]).includes(r.period)) continue
    const p = r.period as Period
    let u = byUser.get(r.user_id)
    if (!u) { u = { userId: r.user_id, name: r.user_name, cells: Object.fromEntries(PERIODS.map(x => [x, empty()])) as Record<Period, UsageCell> }; byUser.set(r.user_id, u) }
    const cell = { questions: Number(r.questions), tokens: Number(r.tokens), cost: Number(r.cost_usd) }
    u.cells[p] = cell
    total[p].questions += cell.questions
    total[p].tokens += cell.tokens
    total[p].cost += cell.cost
  }
  const users = [...byUser.values()].sort((a, b) => b.cells.all.cost - a.cells.all.cost || a.name.localeCompare(b.name))
  return { users, total }
}

export interface ModelUsage { model: string; cells: Record<Period, UsageCell> }
export interface UsageByModelRaw { user_id: string; model: string; period: string; calls: number | string; tokens: number | string; cost_usd: number | string }

/** Groups the per-user-and-model rows into user id -> list of models (most expensive first). "questions" holds the number of AI calls. */
export function pivotModels(rows: UsageByModelRaw[]): Map<string, ModelUsage[]> {
  const byUser = new Map<string, Map<string, ModelUsage>>()
  for (const r of rows) {
    if (!(PERIODS as readonly string[]).includes(r.period)) continue
    let models = byUser.get(r.user_id)
    if (!models) { models = new Map(); byUser.set(r.user_id, models) }
    let m = models.get(r.model)
    if (!m) { m = { model: r.model, cells: Object.fromEntries(PERIODS.map(x => [x, empty()])) as Record<Period, UsageCell> }; models.set(r.model, m) }
    m.cells[r.period as Period] = { questions: Number(r.calls), tokens: Number(r.tokens), cost: Number(r.cost_usd) }
  }
  const out = new Map<string, ModelUsage[]>()
  for (const [uid, models] of byUser) out.set(uid, [...models.values()].sort((a, b) => b.cells.all.cost - a.cells.all.cost || a.model.localeCompare(b.model)))
  return out
}

export async function fetchUsageByUser() {
  const [u, m] = await Promise.all([supabase.rpc('ai_usage_by_user'), supabase.rpc('ai_usage_by_user_model')])
  if (u.error) throw u.error
  if (m.error) throw m.error
  return { ...pivotUsage((u.data ?? []) as UsageByUserRaw[]), models: pivotModels((m.data ?? []) as UsageByModelRaw[]) }
}

export const fmtTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n))
export const fmtCost = (n: number) => (n === 0 ? '$0' : n < 0.01 ? `$${n.toFixed(4)}` : n < 1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`)
