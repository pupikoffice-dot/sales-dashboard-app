// The expenses look-up: the same data (get_expense_data, super admin only) and the same calculations as the
// R&D > Expenses pages, cut down to a summary small enough for the model.

import {
  companiesWithData, companiesWithoutRevenue, defaultThrough, lastMonthWithData, pctChange, pctOfRevenue, summarize, yearsAvailable,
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

const add = (a: number[]) => a.reduce((x, y) => x + y, 0)
const month = (v: unknown) => { const n = Math.trunc(Number(v)); return n >= 1 && n <= 12 ? n : undefined }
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

  // The period is from_month..through_month. A start after the default end means "that month".
  const askedFrom = month(input.from_month) ?? 1
  const askedThrough = month(input.through_month)
  const through = askedThrough ?? Math.max(askedFrom, defaultThrough(data, year, today))
  const from = Math.min(askedFrom, through)
  const last = lastMonthWithData(data, year, company === 'group' ? undefined : company)
  if (from > last) {
    return { noData: true, note: `The expense file for ${year} has nothing from month ${from} yet (last month with figures: ${last}). Say it is not available, not zero.` }
  }
  const span = (a: number[]) => add(a.slice(from - 1, through))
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

  const byMonth = Array.from({ length: through - from + 1 }, (_, i) => {
    const m = from - 1 + i
    return { month: m + 1, amount: filtered ? add(cards.map(c => c.months[m])) : now.total[m] }
  })
  const total = add(byMonth.map(m => m.amount))
  const previousTotal = !before ? null : filtered ? add(oldCards.map(c => span(c.months))) : span(before.total)
  const revenue = span(now.revenue)

  // A card that stopped this year must still show as a decrease, so rank over both years.
  const old = new Map(oldCards.map(c => [key(c), c]))
  const current = new Map(cards.map(c => [key(c), c]))
  const rows = [...new Set([...current.keys(), ...old.keys()])].map(k => {
    const c = current.get(k)
    const p = old.get(k)
    const any = (c ?? p)!
    const amount = c ? span(c.months) : 0
    const previous = p ? span(p.months) : 0
    return {
      company: any.co, card: any.card, name: any.name, category: catName.get(any.cat) ?? any.cat,
      secondCategory: any.cat2 ? cat2Name.get(any.cat2) ?? any.cat2 : undefined,
      amount, previous: before ? previous : null, increase: before ? amount - previous : null,
    }
  }).filter(r => r.amount !== 0 || !!r.previous)
  const byIncrease = input.sort === 'increase' && before
  rows.sort((a, b) => (byIncrease ? b.increase! - a.increase! : b.amount - a.amount))
  const limit = Math.max(1, Math.min(Number(input.limit) || 15, 50))
  const shown = rows.slice(0, limit)
  // for "what grew / shrank" the biggest falls matter as much as the biggest rises
  if (byIncrease && rows.length > limit) shown.splice(-Math.ceil(limit / 3), Math.ceil(limit / 3), ...rows.slice(-Math.ceil(limit / 3)))

  const table = (s: Summary, o: Summary | null, which: 'categories' | 'categories2') =>
    s[which]
      .filter(c => !(company === 'group' && c.code === INTERCOMPANY))
      .map(c => {
        const amount = span(c.months)
        const old = o?.[which].find(x => x.code === c.code)
        return { category: c.label, amount, previous: o ? (old ? span(old.months) : 0) : null, pctOfRevenue: pctOfRevenue(amount, revenue) }
      })
      .filter(c => c.amount !== 0 || !!c.previous)
      .sort((a, b) => b.amount - a.amount)

  // a group answer carries its own split, so one look-up answers "all companies"
  const counted = (list: CardRow[], co: string) => add(list.filter(c => c.co === co && !c.excluded).map(c => span(c.months)))
  const byCompany = company !== 'group' ? undefined : companiesWithData(data)
    .filter(co => cards.some(c => c.co === co) || oldCards.some(c => c.co === co))
    .map(co => ({ company: co, amount: counted(cards, co), previous: before ? counted(oldCards, co) : null }))

  const noRevenue = companiesWithoutRevenue(data, year).filter(c => company === 'group' || c === company)
  return {
    company,
    period: { year, fromMonth: from, throughMonth: through },
    filesLoaded: data.loads.filter(l => l.y === year && (company === 'group' || l.co === company)).map(l => ({ company: l.co, loaded: l.at.slice(0, 10) })),
    previousPeriod: before ? { year: year - 1, fromMonth: from, throughMonth: through } : undefined,
    total,
    previousTotal,
    byCompany,
    groupNote: company === 'group' ? 'Show every row of byCompany and then total as the group total. Baloo is part of the group and is allowed here: it has no tick box of its own and is covered by ticking Pupik and Monkeytime.' : undefined,
    changePct: previousTotal === null ? null : pctChange(total, previousTotal),
    revenue,
    pctOfRevenue: pctOfRevenue(total, revenue),
    revenueWarning: noRevenue.length ? `No revenue is loaded for: ${noRevenue.join(', ')}. Say that the percentage of revenue is affected.` : undefined,
    intercompanyNote: company === 'group' ? 'Group totals leave out charges between the group companies.' : undefined,
    byMonth,
    categories: filtered ? undefined : table(now, before, 'categories'),
    secondCategories: filtered || !(data.categories2 ?? []).length ? undefined : table(now, before, 'categories2'),
    cards: shown,
    cardCount: rows.length,
  }
}
