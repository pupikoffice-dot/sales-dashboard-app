// The data look-ups the AI assistant may call (stage 2).
//
// Security rule: every look-up is a database function called with the CALLER'S OWN sign-in token (the `rpc` passed in
// is a Supabase client built from the user's Authorization header, never the service key). Each function checks that
// user's companies, agent limit, hidden years and page rights itself, so the assistant can only read what the same user
// can open in the dashboard. `p_as` ("view as") is always null and is not offered to the model.
//
// A function that answers null means "this user may not see this"; that becomes { noAccess: true } so the model says
// so instead of guessing. Results are trimmed (long lists cut, numbers rounded) to keep answers small and cheap.
//
// Pure TypeScript (no Deno APIs) so the web app's tests can import it.

import { EXPENSE_SCOPES, expenseScopeError, expenseSummary } from './expenses.ts'
import { brandStock, NOTHING_VISIBLE, type BrandSummary, type StockItemRow } from './stockBrand.ts'
import { coverSummary, type CoverRow } from './stockCover.ts'
import type { ToolCall, ToolDef, ToolResult } from './types.ts'

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>

const COMPANIES = ['pupik', 'mt', 'grow', 'gold'] as const
const company = {
  type: 'string',
  enum: [...COMPANIES],
  description: 'Company: pupik = Pupik, mt = Monkeytime, grow = Grow, gold = Goldbug.',
}
const obj = (properties: Record<string, unknown>, required: string[]) =>
  ({ type: 'object', properties, required, additionalProperties: false })

export const AI_TOOLS: ToolDef[] = [
  {
    name: 'my_access',
    description: 'What the current user may see: companies, agent limit (only these agents\' clients and sales), hidden years, pages. Call this first if unsure what the user can access.',
    parameters: obj({}, []),
  },
  {
    name: 'find_clients',
    description: 'Search clients by name, part of a name or client number. Returns id, name, city, owning agent, cash in the last 12 months and last purchase date. Use the id with client_card.',
    parameters: obj({ company, query: { type: 'string', description: 'Name, part of a name, or client number' } }, ['company', 'query']),
  },
  {
    name: 'find_items',
    description: 'Search items by SKU, name or part of them. Returns sku, name, quantity and cash in the last 12 months, number of clients. Use the sku with item_card or order_item.',
    parameters: obj({ company, query: { type: 'string', description: 'SKU, name or part of them' } }, ['company', 'query']),
  },
  {
    name: 'client_card',
    description: 'One client\'s purchase picture: first/last purchase, last-12-months sold and credits, sales by month and year, top items and brands, items they stopped buying, and this year vs the same months last year. client_id may be a chain id from find_clients ("chain:...").',
    parameters: obj({ company, client_id: { type: 'string' } }, ['company', 'client_id']),
  },
  {
    name: 'item_card',
    description: 'One item\'s picture: stock, sold and returned in the last 12 / 3 months, number of clients, sales by month, top clients, clients who stopped buying it, recent stock moves, and this year vs the same months last year.',
    parameters: obj({ company, sku: { type: 'string' } }, ['company', 'sku']),
  },
  {
    name: 'sales_summary',
    description: 'Sales (invoice lines) for a date range, as on the dashboard Sales pages: net = invoices minus credit notes, plus sold, credits, quantity, documents and clients. Group by total, month, brand, client, item, agent or category; rows are sorted by net (months in date order). Dates are YYYY-MM-DD, inclusive.',
    parameters: obj({
      company,
      from: { type: 'string', description: 'First day, YYYY-MM-DD' },
      to: { type: 'string', description: 'Last day, YYYY-MM-DD' },
      group: { type: 'string', enum: ['total', 'month', 'brand', 'client', 'item', 'agent', 'category'] },
      limit: { type: 'integer', description: 'Rows to return, 1-100 (default 25; months always all)' },
    }, ['company', 'from', 'to', 'group']),
  },
  {
    name: 'item_recent_lines',
    description: 'The latest lines of one item, newest first, each with date, document number, client, agent, quantity, amount and price per piece (unitPrice = amount / quantity, i.e. what was actually charged). Use it for "last N orders of item X" (kind orders) or "last invoices of item X" (kind invoices). Orders exist from January 2026 only; invoices go back to 2020. Credit-note lines are marked creditNote.',
    parameters: obj({
      company, sku: { type: 'string' },
      kind: { type: 'string', enum: ['invoices', 'orders', 'open_orders', 'delivery_notes'], description: 'Default invoices' },
      limit: { type: 'integer', description: '1-50, default 10' },
    }, ['company', 'sku']),
  },
  {
    name: 'last_price',
    description: 'The last prices ONE client was charged for ONE item, newest first, with dates and document numbers. Defaults to invoices (what was really billed); use kind orders to see the latest order price. Price per piece = amount / quantity; credit-note lines are marked creditNote and are not prices.',
    parameters: obj({
      company, sku: { type: 'string' }, client_id: { type: 'string', description: 'Client id from find_clients' },
      kind: { type: 'string', enum: ['invoices', 'orders'], description: 'Default invoices' },
      limit: { type: 'integer', description: '1-20, default 5' },
    }, ['company', 'sku', 'client_id']),
  },
  {
    name: 'find_documents',
    description: 'Find orders, invoices, open orders or open delivery notes by document number (full or the last digits, 3+ characters), by client, and/or by date range (YYYY-MM-DD, inclusive). At least one filter is required. Returns document headers (date, client, agent, line count, total) and, when 3 or fewer documents match, their full item lines with price per piece. For a wide filter (e.g. one whole day) you get headers only: show a summary and offer to open a specific one.',
    parameters: obj({
      company,
      kind: { type: 'string', enum: ['invoices', 'orders', 'open_orders', 'delivery_notes'], description: 'Default orders' },
      doc: { type: 'string', description: 'Document number or its last digits' },
      client_id: { type: 'string' },
      from: { type: 'string' }, to: { type: 'string' },
      limit: { type: 'integer', description: '1-50, default 15' },
    }, ['company']),
  },
  {
    name: 'yearly_overview',
    description: 'Company year by year: sales and credits, receipts collected, imports, and top brands per year. Not available to users limited to agents.',
    parameters: obj({ company }, ['company']),
  },
  {
    name: 'customer_debt',
    description: 'Open customer debt, as on the dashboard Oversight page: total, old debt, amount per month, debt per agent, and the clients owing most (each with old debt and months). Filter by client (number or part of the name) to see one client\'s debt and its age, or by agent number. Negative amounts are credit balances. The figures are from the last ERP debt export, not live: always state the date in asOf. If clientCount is above 1 for a client filter, total is the sum of several clients: list them or ask which one. If the answer has noData or noMatch, say that, never that the debt is zero. Grow is no longer active: in a total across companies, leave Grow out of the sum and show its figure separately as old data.',
    parameters: obj({
      company,
      client: { type: 'string', description: 'Client number or part of the name (optional)' },
      agent: { type: 'string', description: 'ERP agent number (optional)' },
      limit: { type: 'integer', description: 'Clients to list, 1-100 (default 20)' },
    }, ['company']),
  },
  {
    name: 'expenses',
    description: 'Company expenses from the ERP, as on the dashboard Expenses pages (super admin only): total, the same months last year, per month, per category, per company (group answer), the biggest expense cards, revenue and expenses as a percentage of revenue. company: pupik, mt, baloo, or group for a total (charges between group companies left out; for "all companies" or "the group" make ONE call with group, which also splits by company including Baloo; never add companies yourself or ask company by company). previous* figures are the SAME months one year earlier (see previousPeriod), never the month before. Grow and Goldbug have no expense figures. Without year or through_month it covers the latest year, finished months only: always state the period. For one month or a range of months set from_month and through_month (October alone: 10 and 10); monthly figures are available. Filter with category (name or part of it) or card (number or part of the name); sort increase for what grew or fell most against last year. Positive = expense, negative = credit. If the answer has noData or noMatch, say that, never that the amount is zero.',
    parameters: obj({
      company: { type: 'string', enum: [...EXPENSE_SCOPES] },
      year: { type: 'integer', description: 'Optional, default latest' },
      from_month: { type: 'integer', description: 'Optional first month 1-12, default 1. For one month give from_month and through_month the same number' },
      through_month: { type: 'integer', description: 'Optional last month 1-12, default the last finished month' },
      category: { type: 'string', description: 'Category name or part of it (optional)' },
      card: { type: 'string', description: 'Card number or part of its name (optional)' },
      sort: { type: 'string', enum: ['amount', 'increase'], description: 'Order of the cards, default amount' },
      limit: { type: 'integer', description: 'Cards to list, 1-50 (default 15)' },
    }, ['company']),
  },
  {
    name: 'supplier_orders',
    description: 'Goods ordered from SUPPLIERS that have not arrived yet (buying, not customer orders): kind ordered = open purchase order, with the asked delivery date; kind shipped = invoiced by the supplier and on the way, its date is the invoice or sailing date and NOT the arrival date (say so). Returns totals per supplier, overdue and undated quantities, the order lines and, if this user may see costs, values per currency. Never add different currencies together. Say how many lines are overdue (the date has passed) or have no date. Optional supplier (name or part) and item (SKU or name).',
    parameters: obj({
      company, supplier: { type: 'string' }, item: { type: 'string' },
      limit: { type: 'integer', description: 'Lines to list, 1-100 (default 30)' },
    }, ['company']),
  },
  {
    name: 'purchases',
    description: 'What was RECEIVED from suppliers in a period: imports and local purchases, shown separately (local purchases are net of returns to the supplier). Quantities, values in ILS as recorded in the ERP (only for users who may see costs), per supplier, per month and top items, each against the same dates one year earlier (see previousPeriod). Dates YYYY-MM-DD, inclusive; without dates = 1 January to today. Always state the period, and give imports and local purchases as two figures. A missing previous figure means there is no data, not zero. Never add companies into a group total: group companies buy from each other.',
    parameters: obj({
      company, from: { type: 'string' }, to: { type: 'string' }, supplier: { type: 'string' }, item: { type: 'string' },
      limit: { type: 'integer', description: 'Suppliers and items to list, 1-50 (default 20)' },
    }, ['company']),
  },
  {
    name: 'stock_cover',
    description: 'How long each supplier\'s stock will last, as on the Import stock cover page: out-of-stock and soon-empty items per supplier, and the items that run out first. ALWAYS use this (not digests or find_items) when a question names a supplier or brand and asks what will run out or how long its stock will last. For how much stock there is now use stock_by_brand, for past stock stock_history. If it answers noData, pass on that reason and stop: do not guess from other look-ups. Optional supplier (name or part). Slow to run: call once per company.',
    parameters: obj({
      company, supplier: { type: 'string' },
      limit: { type: 'integer', description: 'Items to list, 1-50 (default 20)' },
    }, ['company']),
  },
  {
    name: 'item_cost_history',
    description: 'What one item cost on past imports, newest first (ILS per piece, with date, quantity and document), and its current cost. Only for users who may see costs.',
    parameters: obj({ company, sku: { type: 'string' } }, ['company', 'sku']),
  },
  {
    name: 'stock_by_brand',
    description: 'CURRENT stock per brand, as on the Stock by brand page: items, pieces and (only for users who may see costs) value in ILS at cost; with a brand (part of its name) also that brand\'s items with most pieces. If another company holds the brand it is listed in alsoHeldIn: mention it. Always state asOf, the time of the last stock load. Not for sales (sales_summary) or past stock (stock_history).',
    parameters: obj({
      company, brand: { type: 'string', description: 'Part of the brand name (optional)' },
      limit: { type: 'integer', description: 'Brands or items to list, 1-60 (default 30)' },
    }, ['company']),
  },
  {
    name: 'stock_history',
    description: 'PAST stock quantities (pieces only, no values) of one item (sku), one brand, or the whole company: start and end of a period, the points between, what changed most, and for one item the periods it was out of stock. For stock on one date give from and to the same date. Dates YYYY-MM-DD; without them the last 90 days. Always state the dates returned (the nearest recorded day is used) and say when figures are estimated (calculated from stock movements, not counted). Reliable history exists for Monkeytime only at present; pass on the reason the answer gives for other companies.',
    parameters: obj({
      company, from: { type: 'string' }, to: { type: 'string' },
      sku: { type: 'string', description: 'Exact sku (find_items if unsure)' },
      brand: { type: 'string', description: 'Part of the brand name' },
    }, ['company']),
  },
  {
    name: 'order_item',
    description: 'The order recommendation for one item: stock, sales rate, forecast, what is already on order or on the way, suggested order quantity, run-out date and order-by date. rate12 and forecast_rate are pieces PER DAY (multiply by 30.4 for a month); *_months fields are months. Not available to users limited to agents.',
    parameters: obj({ company, sku: { type: 'string' } }, ['company', 'sku']),
  },
  {
    name: 'slow_stock',
    description: 'Items in stock that sell slowly, across the WHOLE catalogue: stock, sales rate per day, cover in months (stock / monthly sales; null cover = stock but no sales in 12 months), sold in the last 12 and 3 months, last sold, last stock arrival. Default: at least 20 pieces in stock and at least 12 months of cover, ranked by stock quantity (sort cover ranks by months of cover instead). Optional supplier filter. Use it for "what stock is stuck / sells slowly", then item_card on a few of the results to find out why. Not available to users limited to agents.',
    parameters: obj({
      company,
      min_stock: { type: 'number', description: 'Minimum pieces in stock (default 20)' },
      min_cover_months: { type: 'number', description: 'Minimum months of cover (default 12)' },
      supplier: { type: 'string', description: 'Part of the supplier name (optional)' },
      sort: { type: 'string', enum: ['stock', 'cover'], description: 'Default stock' },
      limit: { type: 'integer', description: '1-50, default 25' },
    }, ['company']),
  },
  {
    name: 'digests',
    description: 'Ready-made nightly summaries, exact figures. kind brand_vs_last_year: net sales per brand (and "(total)") for a period against the same days a year earlier; period mtd = month to date, last_month, ytd = year to date; sort change (biggest rise or fall in ILS, default) or net. kind lapsed_clients: clients who bought in the 12 months before a 90-day cutoff but not in the last 90 days, biggest first. kind running_out: visible items that are out of stock or need ordering now, most urgent first, with stock, sales rate, months left, order-by date and suggested order quantity (needs the Order recommendation right; refused for users limited to agents). kind client_changes: clients still buying whose net sales in the last 90 days are double or more (jump) or half or less (drop) of the same 90 days a year earlier, biggest change first; use it for "which clients dropped or jumped" and "unusual sales changes". For what runs out at ONE named supplier or brand use stock_cover instead. Optional scope = part of a brand name, client name/id, item name/SKU or supplier. Fast and cheap: prefer it over sales_summary for "how are we doing against last year", "which brands are up or down", "which clients stopped buying", "what is running out / what should we order". Pupik only for now; users limited to agents see only their own agents, one row per agent.',
    parameters: obj({
      company,
      kind: { type: 'string', enum: ['brand_vs_last_year', 'lapsed_clients', 'running_out', 'client_changes'] },
      period: { type: 'string', enum: ['mtd', 'last_month', 'ytd'], description: 'For brand_vs_last_year; leave out for lapsed_clients' },
      scope: { type: 'string', description: 'Part of a brand name, client name or client id (optional)' },
      sort: { type: 'string', enum: ['change', 'net'], description: 'Default change' },
      limit: { type: 'integer', description: '1-100, default 25' },
    }, ['company', 'kind']),
  },
]

const MAX_CHARS = 20_000
const NO_ACCESS = { noAccess: true, note: 'This user may not see this (company, agent limit, hidden year or page right). Say so; do not guess.' }

/** Round every number to at most 2 decimals (whole numbers stay whole). */
export function roundDeep(v: unknown): unknown {
  if (typeof v === 'number') return Number.isInteger(v) ? v : Math.round(v * 100) / 100
  if (Array.isArray(v)) return v.map(roundDeep)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roundDeep(x)]))
  return v
}

const take = <T>(a: unknown, n: number): T[] | undefined => (Array.isArray(a) ? (a as T[]).slice(0, n) : undefined)
const last = <T>(a: unknown, n: number): T[] | undefined => (Array.isArray(a) ? (a as T[]).slice(-n) : undefined)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function trimClientCard(card: Record<string, unknown> | null) {
  if (!card) return null
  return { ...card, months: last(card.months, 24), topItems: take(card.topItems, 15), topBrands: take(card.topBrands, 10), stopped: take(card.stopped, 10) }
}

export function trimItemCard(card: Record<string, unknown> | null) {
  if (!card) return null
  const { stockDaily: _drop, ...rest } = card
  return { ...rest, months: last(card.months, 24), topClients: take(card.topClients, 15), stopped: take(card.stopped, 10), moves: take(card.moves, 10) }
}

export function trimVsLastYear(vs: Record<string, unknown> | null) {
  if (!vs) return null
  return { ...vs, items: take(vs.items, 15), brands: take(vs.brands, 10), clients: take(vs.clients, 15) }
}

/** Keep the top `n` brands of each year (by net). */
export function trimYearly(y: Record<string, unknown> | null, n = 8) {
  if (!y) return null
  const topPerYear = (rows: unknown, key: string) => {
    if (!Array.isArray(rows)) return rows
    const byYear = new Map<number, Array<Record<string, number>>>()
    for (const r of rows as Array<Record<string, number>>) {
      const list = byYear.get(r.year) ?? []
      list.push(r)
      byYear.set(r.year, list)
    }
    return [...byYear.values()].flatMap(list => list.sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0)).slice(0, n))
  }
  return { ...y, brandSales: topPerYear(y.brandSales, 'net'), brandImports: topPerYear(y.brandImports, 'qty') }
}

const ORDER_FIELDS = [
  'sku', 'item_name', 'supplier', 'stock', 'rate12', 'forecast_rate', 'trend', 'sold_qty12', 'sold_months12', 'last_sold',
  'pipeline_qty', 'b2_qty', 'b2_due', 'b6_qty', 'b6_arrival', 'order_qty', 'run_out', 'order_by', 'months_left', 'oos',
  'status', 'lead_months', 'cover_months', 'safety_months', 'last_import_date', 'last_import_qty',
]

async function call(rpc: Rpc, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data ?? null
}

/**
 * The companies a question covers: what the user asked for, cut down to what they may see.
 * Nothing asked (or nothing valid) = all the user's companies. One company = no choice needed.
 */
export function resolveScope(requested: unknown, allowed: unknown): string[] {
  const ok = (Array.isArray(allowed) ? allowed : []).filter((c): c is string => typeof c === 'string' && (COMPANIES as readonly string[]).includes(c))
  const want = (Array.isArray(requested) ? requested : []).filter((c): c is string => typeof c === 'string')
  const picked = ok.filter(c => want.includes(c))
  return picked.length ? picked : ok
}

async function run(name: string, input: Record<string, unknown>, rpc: Rpc, scope?: string[]): Promise<unknown> {
  const co = str(input.company)
  // Expenses has its own company list (Baloo and the group total) and its own tick-box rule.
  if (name === 'expenses') {
    if (co === 'gold') return { noData: true, note: 'Goldbug expenses are deliberately not shown on the dashboard: since mid-2026 an outside accounting firm keeps its books, so the ERP figures are incomplete. Say they are not available here, never that there were none.' }
    if (co === 'grow') return { noData: true, note: 'There are no separate expense figures for Grow. This does not mean there were no expenses: say they are not available.' }
    if (!(EXPENSE_SCOPES as readonly string[]).includes(co)) return { error: 'Unknown company. Use pupik, mt, baloo or group.' }
    const refused = expenseScopeError(co, scope)
    if (refused) return { error: refused }
    const data = await call(rpc, 'get_expense_data', {})
    return data === null ? NO_ACCESS : expenseSummary(data as Parameters<typeof expenseSummary>[0], input)
  }
  if (name !== 'my_access' &&!(COMPANIES as readonly string[]).includes(co)) return { error: 'Unknown company. Use pupik, mt, grow or gold.' }
  if (name !== 'my_access' && scope && scope.length && !scope.includes(co)) {
    return { error: `The user limited this question to: ${scope.join(', ')}. Do not use ${co}; ask the user to tick it if they want it included.` }
  }
  if (co === 'grow' && ['supplier_orders', 'purchases', 'stock_cover', 'item_cost_history', 'stock_by_brand', 'stock_history'].includes(name)) {
    return { noData: true, note: 'Grow is no longer active and has no supplier or stock figures here. Say they are not available, never that they are zero.' }
  }
  switch (name) {
    case 'supplier_orders': {
      const res = await call(rpc, 'ai_supplier_orders', {
        p_company: co, p_supplier: str(input.supplier) || null, p_item: str(input.item) || null, p_limit: Number(input.limit) || 30,
      })
      return res ?? NO_ACCESS
    }
    case 'purchases': {
      const res = await call(rpc, 'ai_purchases', {
        p_company: co, p_from: str(input.from) || null, p_to: str(input.to) || null,
        p_supplier: str(input.supplier) || null, p_item: str(input.item) || null, p_limit: Number(input.limit) || 20,
      })
      return res ?? NO_ACCESS
    }
    case 'stock_cover': {
      const rows = await call(rpc, 'get_import_cover', { p_company: co, p_show_hidden: true, p_as: null })
      return rows === null ? NO_ACCESS : coverSummary(rows as CoverRow[], str(input.supplier), Number(input.limit))
    }
    case 'item_cost_history': {
      const res = await call(rpc, 'get_item_cost_history', { p_company: co, p_sku: str(input.sku) }) as { cost: number | null; history: unknown[] } | null
      if (res === null) return NO_ACCESS
      const history = take(res.history, 15) ?? []
      if (!history.length && res.cost === null) return { currency: 'ILS', noData: true, note: 'No past import or cost is on file for this item. Do not say the cost is zero.' }
      return { currency: 'ILS', cost: res.cost, history }
    }
    case 'stock_by_brand': {
      const summary = await call(rpc, 'get_stock_by_brand', {}) as BrandSummary | null
      if (summary === null) return NO_ACCESS
      if (!summary.rows.length) return NOTHING_VISIBLE
      const brand = str(input.brand)
      const [asOf, items] = await Promise.all([
        call(rpc, 'ai_stock_asof', {}),
        brand ? call(rpc, 'get_stock_items', {}) : null,
      ])
      return brandStock(summary, (items as { rows: StockItemRow[] } | null)?.rows ?? [], (asOf ?? {}) as Record<string, string>,
        co, brand, Number(input.limit), scope)
    }
    case 'stock_history': {
      const res = await call(rpc, 'ai_stock_history', {
        p_company: co, p_from: str(input.from) || null, p_to: str(input.to) || null,
        p_sku: str(input.sku) || null, p_brand: str(input.brand) || null,
      })
      return res ?? NO_ACCESS
    }
    case 'my_access':
      return (await call(rpc, 'ai_my_access', {})) ?? NO_ACCESS
    case 'find_clients': {
      const q = str(input.query)
      if (q.length < 2) return { error: 'Give at least 2 characters to search.' }
      const hits = await call(rpc, 'search_purchase_clients', { p_company: co, p_query: q, p_as: null })
      return hits === null ? NO_ACCESS : { hits: take(hits, 15) ?? [] }
    }
    case 'find_items': {
      const q = str(input.query)
      if (q.length < 2) return { error: 'Give at least 2 characters to search.' }
      const hits = await call(rpc, 'search_purchase_items', { p_company: co, p_query: q, p_as: null })
      return hits === null ? NO_ACCESS : { hits: take(hits, 15) ?? [] }
    }
    case 'client_card': {
      const id = str(input.client_id)
      const [card, vs] = await Promise.all([
        call(rpc, 'get_client_card', { p_company: co, p_client_id: id, p_as: null }),
        call(rpc, 'get_client_vs_last_year', { p_company: co, p_client_id: id, p_as: null }),
      ])
      if (card === null) return NO_ACCESS
      return { card: trimClientCard(card as Record<string, unknown>), vsLastYear: trimVsLastYear(vs as Record<string, unknown> | null) }
    }
    case 'item_card': {
      const sku = str(input.sku)
      const [card, vs] = await Promise.all([
        call(rpc, 'get_item_card', { p_company: co, p_sku: sku, p_as: null }),
        call(rpc, 'get_item_vs_last_year', { p_company: co, p_sku: sku, p_as: null }),
      ])
      if (card === null) return NO_ACCESS
      return { card: trimItemCard(card as Record<string, unknown>), vsLastYear: trimVsLastYear(vs as Record<string, unknown> | null) }
    }
    case 'sales_summary': {
      const limit = Number.isFinite(Number(input.limit)) ? Number(input.limit) : 25
      const res = await call(rpc, 'ai_sales_summary', {
        p_company: co, p_from: str(input.from), p_to: str(input.to), p_group: str(input.group) || 'total', p_limit: limit,
      })
      return res ?? NO_ACCESS
    }
    case 'item_recent_lines': {
      const res = await call(rpc, 'ai_item_lines', {
        p_company: co, p_sku: str(input.sku), p_client_id: null, p_kind: str(input.kind) || 'invoices', p_limit: Number(input.limit) || 10,
      })
      return res ?? NO_ACCESS
    }
    case 'last_price': {
      const res = await call(rpc, 'ai_item_lines', {
        p_company: co, p_sku: str(input.sku), p_client_id: str(input.client_id), p_kind: str(input.kind) || 'invoices', p_limit: Number(input.limit) || 5,
      })
      return res ?? NO_ACCESS
    }
    case 'find_documents': {
      const res = await call(rpc, 'ai_documents', {
        p_company: co, p_kind: str(input.kind) || 'orders', p_doc: str(input.doc) || null, p_client_id: str(input.client_id) || null,
        p_from: str(input.from) || null, p_to: str(input.to) || null, p_limit: Number(input.limit) || 15,
      })
      return res ?? NO_ACCESS
    }
    case 'yearly_overview': {
      const y = await call(rpc, 'get_yearly_overview', { p_company: co, p_as: null })
      return y === null ? NO_ACCESS : trimYearly(y as Record<string, unknown>)
    }
    case 'customer_debt': {
      const res = await call(rpc, 'ai_customer_debt', {
        p_company: co, p_client: str(input.client) || null, p_agent: str(input.agent) || null, p_limit: Number(input.limit) || 20,
      })
      if (res === null) return NO_ACCESS
      return co === 'grow'
        ? { warning: 'Grow is no longer active. This is old data, not current debt: say so. Never add it into a total with other companies; show it separately.', ...(res as Record<string, unknown>) }
        : res
    }
    case 'order_item': {
      const res = await call(rpc, 'get_order_item', { p_company: co, p_sku: str(input.sku), p_as: null }) as { row: Record<string, unknown> | null } | null
      if (res === null) return NO_ACCESS
      if (!res.row) return { notListed: true, note: 'The order engine does not list this item (no stock and fewer than 3 selling months in the last 12).' }
      return Object.fromEntries(ORDER_FIELDS.filter(f => f in res.row!).map(f => [f, res.row![f]]))
    }
    case 'slow_stock': {
      const res = await call(rpc, 'ai_slow_stock', {
        p_company: co, p_min_stock: Number.isFinite(Number(input.min_stock)) ? Number(input.min_stock) : 20,
        p_min_cover_months: Number.isFinite(Number(input.min_cover_months)) ? Number(input.min_cover_months) : 12,
        p_supplier: str(input.supplier) || null, p_sort: str(input.sort) === 'cover' ? 'cover' : 'stock', p_limit: Number(input.limit) || 25,
      })
      return res ?? NO_ACCESS
    }
    case 'digests': {
      const res = await call(rpc, 'ai_digests', {
        p_company: co, p_kind: str(input.kind), p_period: str(input.period) || null, p_scope: str(input.scope) || null,
        p_sort: str(input.sort) === 'net' ? 'net' : 'change', p_limit: Number(input.limit) || 25,
      })
      return res ?? NO_ACCESS
    }
    default:
      return { error: `Unknown tool ${name}` }
  }
}

/** Run one tool call for the model. Never throws: failures come back as an error result the model can read. */
export async function runTool(tc: ToolCall, rpc: Rpc, scope?: string[]): Promise<ToolResult> {
  try {
    const out = roundDeep(await run(tc.name, tc.input ?? {}, rpc, scope))
    let content = JSON.stringify(out)
    if (content.length > MAX_CHARS) content = content.slice(0, MAX_CHARS) + '…[cut: answer too long, ask a narrower question]'
    const isError = !!out && typeof out === 'object' && 'error' in (out as Record<string, unknown>)
    return { id: tc.id, name: tc.name, content, isError }
  } catch (e) {
    return { id: tc.id, name: tc.name, content: JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), isError: true }
  }
}
