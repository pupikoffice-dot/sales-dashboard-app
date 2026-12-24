// The expenses look-up: the same data (get_expense_data, super admin only) and the same calculations as the
// R&D > Expenses pages, cut down to a summary small enough for the model.

import {
  companiesWithData, companiesWithoutRevenue, defaultThrough, pctChange, pctOfRevenue, summarize, yearsAvailable,
  EXPENSE_COMPANIES, INTERCOMPANY, type CardRow, type ExpenseData, type Scope, type Summary,
} from '../../../../src/lib/expenses/calc.ts'

export const EXPENSE_SCOPES = ['group', ...EXPENSE_COMPANIES] as const

/** Which companies the user ticked in the chat: the group total and Baloo need both Pupik and Monkeytime ticked. */
export function expenseScopeError(company: string, scope?: string[]): string | null {
  if (!scope?.length) return null
  const needed = company === 'group' || company === 'baloo' ? ['pupik', 'mt'] : [company]
  if (needed.every(c => scope.includes(c))) return null
  return `The user limited this question to: ${scope.join(', ')}. Do not look up ${company}; ask the user to tick ${needed.join(' and ')} if they want it.`
}

const sum = (a: number[], through: number) => a.slice(0, through).reduce((x, y) => x + y, 0)
const key = (c: CardRow) => `${c.co}|${c.card}`
const has = (hay: string | undefined, needle: string) => !!hay && hay.toLowerCase().includes(needle.toLowerCase())

export function expenseSummary(data: ExpenseData, input: Record<string, unknown>, today = new Date()) {
  const company = String(input.company)
  const years = yearsAvailable(data)
  const year = Number(input.year) || years[0]
  const scope: Scope = company === 'group' ? { kind: 'group' } : { kind: 'company', co: company }
  const hasCompany = company === 'group' || companiesWithData(data).includes(company)
  if (!hasCompany || !data.lines.some(l => l.y === year && (company === 'group' || l.co === company))) {
    return { noData: true, note: 'No expense figures for this company and year. This does not mean there were no expenses: say they are not available.', yearsAvailable: years, companiesAvailable: companiesWithData(data) }
  }

  const asked = Number(input.through_month)
  const through = asked >= 1 && asked <= 12 ? Math.trunc(asked) : defaultThrough(data, year, today)
  const now: Summary = summarize(data, scope, year, through)
  const before = years.includes(year - 1) ? summarize(data, scope, year - 1, through) : null

  const catName = new Map(data.categories.map(c => [c.code, c.label]))
  const cat2Name = new Map((data.categories2 ?? []).map(c => [c.code, c.label]))
  const category = String(input.category ?? '').trim()
  const card = String(input.card ?? '').trim()
  const filtered = !!(category || card)
  const matches = (c: CardRow) =>
    (!category || has(catName.get(c.cat), category) || has(cat2Name.get(c.cat2), category) || c.cat === category) &&
    (!card || c.card === card || has(c.name, card))

  // Group view leaves intercompany cards out of the totals, unless the question is only about them.
  const pick = (s: Summary | null) => {
    const hit = (s?.cards ?? []).filter(matches)
    const counted = hit.filter(c => !c.excluded)
    return counted.length ? counted : hit
  }
  const cards = pick(now)
  const oldCards = pick(before)
  if (filtered && !cards.length && !oldCards.length) {
    return { noMatch: true, note: 'No expense card or category matches. This does not mean the amount is zero.', categoriesAvailable: now.categories.map(c => c.label), secondCategoriesAvailable: (data.categories2 ?? []).map(c => c.label) }
  }

  const months = Array.from({ length: through }, (_, i) => (filtered ? cards.reduce((a, c) => a + c.months[i], 0) : now.total[i]))
  const total = sum(months, through)
  const previousTotal = !before ? null : filtered ? oldCards.reduce((a, c) => a + c.ytd, 0) : before.totalYtd
  const revenue = now.revenueYtd

  // A card that stopped this year must still show as a decrease, so rank over both years.
  const old = new Map(oldCards.map(c => [key(c), c]))
  const current = new Map(cards.map(c => [key(c), c]))
  const rows = [...new Set([...current.keys(), ...old.keys()])].map(k => {
    const c = current.get(k)
    const p = old.get(k)
    const any = (c ?? p)!
    const amount = c?.ytd ?? 0
    return {
      company: any.co, card: any.card, name: any.name, category: catName.get(any.cat) ?? any.cat,
      secondCategory: any.cat2 ? cat2Name.get(any.cat2) ?? any.cat2 : undefined,
      amount, previous: before ? p?.ytd ?? 0 : null, increase: before ? amount - (p?.ytd ?? 0) : null,
    }
  })
  const byIncrease = input.sort === 'increase' && before
  rows.sort((a, b) => (byIncrease ? b.increase! - a.increase! : b.amount - a.amount))
  const limit = Math.max(1, Math.min(Number(input.limit) || 15, 50))
  const shown = rows.slice(0, limit)
  // for "what grew / shrank" the biggest falls matter as much as the biggest rises
  if (byIncrease && rows.length > limit) shown.splice(-Math.ceil(limit / 3), Math.ceil(limit / 3), ...rows.slice(-Math.ceil(limit / 3)))

  const table = (s: Summary, o: Summary | null, which: 'categories' | 'categories2') =>
    s[which]
      .filter(c => !(company === 'group' && c.code === INTERCOMPANY))
      .map(c => ({
        category: c.label, amount: c.ytd,
        previous: o ? o[which].find(x => x.code === c.code)?.ytd ?? 0 : null,
        pctOfRevenue: pctOfRevenue(c.ytd, revenue),
      }))
      .sort((a, b) => b.amount - a.amount)

  const noRevenue = companiesWithoutRevenue(data, year).filter(c => company === 'group' || c === company)
  return {
    company,
    period: { year, fromMonth: 1, throughMonth: through },
    filesLoaded: data.loads.filter(l => l.y === year && (company === 'group' || l.co === company)).map(l => ({ company: l.co, loaded: l.at.slice(0, 10) })),
    total,
    previousTotal,
    changePct: previousTotal === null ? null : pctChange(total, previousTotal),
    revenue,
    pctOfRevenue: pctOfRevenue(total, revenue),
    revenueWarning: noRevenue.length ? `No revenue is loaded for: ${noRevenue.join(', ')}. Say that the percentage of revenue is affected.` : undefined,
    intercompanyNote: company === 'group' ? 'Group totals leave out charges between the group companies.' : undefined,
    byMonth: months,
    categories: filtered ? undefined : table(now, before, 'categories'),
    secondCategories: filtered || !(data.categories2 ?? []).length ? undefined : table(now, before, 'categories2'),
    cards: shown,
    cardCount: rows.length,
  }
}
