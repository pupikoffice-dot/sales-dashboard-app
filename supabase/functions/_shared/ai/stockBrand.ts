// "How much stock of a brand do we have": the rows of the Stock by brand page (get_stock_by_brand, get_stock_items),
// cut to what the assistant needs. The database already limits them to the user's companies and page right, and gives
// values only to users who may see costs. Pure TypeScript so the web app's tests can import it.

export interface BrandRow {
  co: string
  brand: string
  items: number
  inStock: number
  units: number
  value: number | null
  noCost: number | null
}
export interface StockItemRow { co: string; brand: string; sku: string; name: string; qty: number; cost: number | null }
export interface BrandSummary { showValue: boolean; rows: BrandRow[] }

export const NOTHING_VISIBLE = {
  noData: true,
  note: 'No stock figures are visible to this user here (no right to the Stock by brand page, or nothing loaded). Say so; do not say the stock is zero.',
}

export function brandStock(
  summary: BrandSummary,
  items: StockItemRow[],
  asOf: Record<string, string>,
  company: string,
  brand: string,
  limit: number,
  scope?: string[],
) {
  const show = summary.showValue
  const n = Math.max(1, Math.min(limit || 30, 60))
  const want = brand.toLowerCase()
  const matches = (b: string) => !want || b.toLowerCase().includes(want)
  const rank = (a: BrandRow, b: BrandRow) => (show ? (b.value ?? 0) - (a.value ?? 0) : 0) || b.units - a.units
  const slim = (r: BrandRow) => ({
    brand: r.brand, items: r.items, inStock: r.inStock, units: r.units,
    ...(show ? { value: r.value, ...(r.noCost ? { itemsWithoutCost: r.noCost } : {}) } : {}),
  })
  const alsoHeldIn = want
    ? summary.rows
      .filter(r => r.co !== company && matches(r.brand) && r.units > 0 && (!scope?.length || scope.includes(r.co)))
      .map(r => ({ company: r.co, brand: r.brand, units: r.units, ...(show ? { value: r.value } : {}), asOf: asOf[r.co] }))
    : []
  const also = alsoHeldIn.length ? { alsoHeldIn } : {}

  const own = summary.rows.filter(r => r.co === company)
  const picked = own.filter(r => matches(r.brand)).sort(rank)
  if (!picked.length) {
    if (alsoHeldIn.length) {
      return { company, notInThisCompany: true, ...also, note: 'This company has no stock records for the brand; another company holds it. Give those figures and name the company.' }
    }
    if (want) {
      return { company, noMatch: true, note: 'No brand by this name in the stock of the companies looked at. Do not say it is out of stock: say nothing matched.' }
    }
    return { company, noData: true, note: 'There are no current stock records for this company. Say the figure is not available, not that the stock is zero.' }
  }

  const units = picked.reduce((s, r) => s + r.units, 0)
  const value = picked.reduce((s, r) => s + (r.value ?? 0), 0)
  const list = want
    ? items
      .filter(i => i.co === company && i.qty > 0 && matches(i.brand))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, n)
      .map(i => ({ sku: i.sku, name: i.name, brand: i.brand, qty: i.qty, ...(show && i.cost !== null ? { value: i.qty * i.cost } : {}) }))
    : undefined
  return {
    company,
    asOf: asOf[company],
    showValue: show,
    ...(show ? { currency: 'ILS', valueNote: 'Value = current pieces at current cost.' } : {}),
    brandCount: picked.length,
    totals: { units, ...(show ? { value } : {}) },
    brands: picked.slice(0, n).map(slim),
    ...(list ? { items: list } : {}),
    ...also,
  }
}
