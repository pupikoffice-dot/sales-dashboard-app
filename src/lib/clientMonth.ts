// The "This month" box of the client card: fixed rules over the lines that get_client_month returns, no AI.
// "Usual by now" is the average, over the previous full months, of what was bought up to the same day of the month,
// so a part month is never compared with a full one.
import { supabase } from './supabase'

export interface ClientMonthItem {
  sku: string
  name: string
  brand: string
  /** Service, discount and number-only codes: counted in the totals, never suggested. */
  other: boolean
  cur: number
  curQty: number
  /** Same days of the same month last year. */
  ly: number
  usualByNow: number
  usualMonth: number
  /** Separate purchase days in the previous full months. */
  prevDates: number
  firstPrev: string | null
  lastPrev: string | null
  orderedQty: number
  orderedCash: number
  sentQty: number
  sentCash: number
  /** Free stock of the card's company, without warehouse 002. */
  stock?: number
  /** Pupik cards only: free Monkeytime stock; null when the user may not see Monkeytime. */
  stockMt?: number | null
}
export interface ClientMonthData {
  today: string
  /** Latest sales line of the company: how fresh the figures are. */
  dataThrough: string | null
  /** Months the "usual" figures average over (up to 12; fewer for a new client). */
  months: number
  items: ClientMonthItem[]
}

export interface BrandDiff { brand: string; cur: number; ly: number; usualByNow: number; diff: number }
export interface OverdueItem extends ClientMonthItem { everyDays: number; daysSince: number }

const DAY = 86_400_000
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)

export type StockShown = { kind: 'own' | 'mt'; qty: number } | { kind: 'none' | 'unknown' }

/** What to say about an item's stock. "none" only when every warehouse it could ship from is known to be empty. */
export function stockToShow(company: string, i: { stock?: number; stockMt?: number | null }): StockShown {
  if (i.stock === undefined) return { kind: 'unknown' }
  if (i.stock > 0) return { kind: 'own', qty: i.stock }
  if (company !== 'pupik') return { kind: 'none' }
  if (i.stockMt == null) return { kind: 'unknown' }
  return i.stockMt > 0 ? { kind: 'mt', qty: i.stockMt } : { kind: 'none' }
}

export function summarizeClientMonth(d: ClientMonthData, company: string) {
  const sum = (f: (i: ClientMonthItem) => number) => d.items.reduce((s, i) => s + f(i), 0)

  const byBrand = new Map<string, BrandDiff>()
  for (const i of d.items) {
    if (i.other) continue
    const b = byBrand.get(i.brand) ?? { brand: i.brand, cur: 0, ly: 0, usualByNow: 0, diff: 0 }
    b.cur += i.cur
    b.ly += i.ly
    b.usualByNow += i.usualByNow
    b.diff = b.cur - b.usualByNow
    byBrand.set(i.brand, b)
  }

  const overdue: OverdueItem[] = []
  let outOfStock = 0
  for (const i of d.items) {
    if (i.other || i.curQty > 0 || i.orderedQty > 0 || i.sentQty > 0) continue
    if (i.prevDates < 3 || !i.firstPrev || !i.lastPrev) continue
    const everyDays = Math.round(daysBetween(i.firstPrev, i.lastPrev) / (i.prevDates - 1))
    const daysSince = daysBetween(i.lastPrev, d.today)
    // past its own rhythm, but not so long ago that it simply stopped (the card lists those separately)
    if (daysSince < everyDays || daysSince > Math.max(3 * everyDays, 120)) continue
    // only what can be sold today is suggested; an unknown stock stays listed
    if (stockToShow(company, i).kind === 'none') outOfStock++
    else overdue.push({ ...i, everyDays, daysSince })
  }

  return {
    cur: sum(i => i.cur),
    ly: sum(i => i.ly),
    usualByNow: sum(i => i.usualByNow),
    usualMonth: sum(i => i.usualMonth),
    orderedCash: sum(i => i.orderedCash),
    sentCash: sum(i => i.sentCash),
    brands: [...byBrand.values()]
      .filter(b => Math.round(b.diff) !== 0)
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
      .slice(0, 6),
    newItems: d.items.filter(i => !i.other && i.curQty > 0 && i.prevDates === 0).sort((a, b) => b.cur - a.cur).slice(0, 5),
    overdue: overdue.sort((a, b) => b.usualMonth - a.usualMonth).slice(0, 8),
    outOfStock,
    waiting: d.items.filter(i => !i.other && i.orderedQty > 0).sort((a, b) => b.orderedCash - a.orderedCash).slice(0, 8),
  }
}

/** null = the card is not allowed (the card shows its own message then). */
export async function fetchClientMonth(company: string, clientId: string, asUser?: string | null): Promise<ClientMonthData | null> {
  const { data, error } = await supabase.rpc('get_client_month', { p_company: company, p_client_id: clientId, p_as: asUser ?? null })
  if (error) throw new Error(error.message)
  return data as ClientMonthData | null
}
