import type { SalesRow } from '../types/dashboard'
import { withGrow } from './periodMeters'

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Suppliers below this 12-month sales total are dropped from the Oversight matrix. */
const SUPPLIER_MIN_TOTAL = 5000

/**
 * Supplier buckets that are internal (the companies themselves — where
 * numeric/'*' SKUs land) or a catch-all local vendor — hidden from the
 * supplier-analysis tables (Suppliers view options + Oversight matrix).
 */
export const HIDDEN_SUPPLIERS = new Set([
  'Pupik',
  'Monkeytime',
  'Grow',
  'Gold',
  'Local Sup',
  '(No supplier)',
])

export function isHiddenSupplier(name: string | undefined | null): boolean {
  return HIDDEN_SUPPLIERS.has(String(name ?? '').trim())
}

export interface SupplierMonthRow {
  supplier: string
  monthly: number[]
  total: number
  avg: number
  /** Sales in the previous calendar year (January to December). */
  prevTotal: number
  /** Monthly average of the same 12 months one year earlier; not shown, it colours `avg`. */
  prevAvg: number
}

export interface SupplierMonthlyMatrix {
  months: { ym: string; label: string; isCurrent: boolean }[]
  suppliers: SupplierMonthRow[]
  /** Per-month totals across all suppliers (same length as months). */
  monthTotals: number[]
  grandTotal: number
  grandAvg: number
  grandPrevTotal: number
  grandPrevAvg: number
  prevYear: number
  /** Calendar years the previous-year total and the average comparison read, so the page can make sure they are downloaded. */
  prevYears: number[]
  /** Grow sales are counted here with Pupik (they moved into Pupik in 2026). */
  inclGrow: boolean
}

/**
 * Per-supplier monthly sales over the rolling 12 months ending at the current
 * month, plus each supplier's monthly average — so the Oversight matrix shows
 * "monthly sales per supplier vs yearly average". Built from rep891 sales rows
 * (company tag === co.id); supplier comes from the row's resolved supplier name.
 * Pupik includes Grow, in both years, as the yearly sales meters do.
 */
export function computeSupplierMonthlyMatrix(
  companyRows: SalesRow[],
  company: string,
  ctx: { curYear: number; curMonth: number },
): SupplierMonthlyMatrix | null {
  const anchor = new Date(ctx.curYear, ctx.curMonth - 1, 1)
  const months: SupplierMonthlyMatrix['months'] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1)
    months.push({
      ym: `${d.getFullYear()}-${d.getMonth() + 1}`,
      label: `${MONTH_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      isCurrent: i === 0,
    })
  }
  const idx = new Map(months.map((m, i) => [m.ym, i]))

  const prevYear = ctx.curYear - 1
  // the same 12 months one year earlier, for the average comparison: from February on they differ from prevYear
  const earlier = new Set<string>()
  const prevYears = new Set<number>([prevYear])
  for (const m of months) {
    const [y, mo] = m.ym.split('-').map(Number)
    earlier.add(`${y - 1}-${mo}`)
    prevYears.add(y - 1)
  }

  const counted = new Set(withGrow([company]))
  const bySup = new Map<string, number[]>()
  const prevBySup = new Map<string, number>()
  const earlierBySup = new Map<string, number>()
  let inclGrow = false
  for (const r of companyRows) {
    if (!counted.has(String(r.company))) continue // rep891 sales rows are tagged with the bare company id
    const ym = `${Number(r.year)}-${Number(r.month)}`
    const mi = idx.get(ym)
    const inPrevYear = Number(r.year) === prevYear
    const inEarlier = earlier.has(ym)
    if (mi === undefined && !inPrevYear && !inEarlier) continue
    const sup = String(r.supplier || '(No supplier)')
    if (isHiddenSupplier(sup)) continue // internal/company + Local Sup hidden from supplier tables
    if (r.company !== company) inclGrow = true
    // a row can belong to several: the windows and the calendar year overlap
    if (inEarlier) earlierBySup.set(sup, (earlierBySup.get(sup) ?? 0) + (Number(r.cash) || 0))
    if (inPrevYear) prevBySup.set(sup, (prevBySup.get(sup) ?? 0) + (Number(r.cash) || 0))
    if (mi === undefined) continue
    let arr = bySup.get(sup)
    if (!arr) {
      arr = months.map(() => 0)
      bySup.set(sup, arr)
    }
    arr[mi] += Number(r.cash) || 0
  }

  const suppliers = [...bySup.entries()]
    .map(([supplier, monthly]) => {
      const total = monthly.reduce((a, b) => a + b, 0)
      const prevTotal = prevBySup.get(supplier) ?? 0
      return { supplier, monthly, total, avg: total / months.length, prevTotal, prevAvg: (earlierBySup.get(supplier) ?? 0) / 12 }
    })
    .filter(s => s.total >= SUPPLIER_MIN_TOTAL)
    .sort((a, b) => b.total - a.total)

  if (!suppliers.length) return null

  const monthTotals = months.map((_, i) => suppliers.reduce((s, sup) => s + sup.monthly[i], 0))
  const grandTotal = monthTotals.reduce((a, b) => a + b, 0)
  const grandPrevTotal = suppliers.reduce((s, sup) => s + sup.prevTotal, 0)
  return {
    months,
    suppliers,
    monthTotals,
    grandTotal,
    grandAvg: grandTotal / months.length,
    grandPrevTotal,
    grandPrevAvg: suppliers.reduce((s, sup) => s + sup.prevAvg, 0),
    prevYear,
    prevYears: [...prevYears].sort(),
    inclGrow,
  }
}
