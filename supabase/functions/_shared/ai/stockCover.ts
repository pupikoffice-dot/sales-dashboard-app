// "Which supplier's items run out first": the rows of the Import stock cover page (get_import_cover), cut to what the
// assistant needs. Pure TypeScript so the web app's tests can import it.

export interface CoverRow {
  sku: string
  item_name: string
  supplier: string
  stock: number
  /** pieces per day */
  rate12: number
  months_left: number | null
  run_out: string | null
  last_sold: string | null
  b2_qty: number
  b6_qty: number
  b6_arrival: string | null
  hidden: boolean
  sup_hidden?: boolean
}

const slim = (r: CoverRow) => ({
  sku: r.sku,
  name: r.item_name,
  supplier: r.supplier,
  stock: r.stock,
  soldPerMonth: Math.round((r.rate12 ?? 0) * 30.4 * 10) / 10,
  monthsLeft: r.months_left,
  runOut: r.run_out,
  onOrder: r.b2_qty,
  shipped: r.b6_qty,
  shippedInvoiceDate: r.b6_arrival,
  lastSold: r.last_sold,
})

export function coverSummary(rows: CoverRow[], supplier: string, limit: number) {
  const want = supplier.toLowerCase()
  const matching = rows.filter(r => !want || r.supplier.toLowerCase().includes(want))
  const picked = matching.filter(r => !r.hidden)
  // A supplier is often hidden because this company holds none of its stock records (the figures would read as
  // "out of stock"). So give no figures, and say why.
  if (want && !picked.length && matching.length) {
    return {
      noData: true,
      hiddenOnPage: [...new Set(matching.map(r => r.supplier))].sort(),
      note: 'Hidden on the Import stock cover page for this company, so there is no reliable stock figure here: say that, never that it is out of stock or that nothing will run out. Its stock may be held under another company: offer to check there.',
    }
  }
  const hiddenSuppliers = [...new Set(rows.filter(r => r.sup_hidden).map(r => r.supplier))].sort()
  if (!picked.length) {
    return { noMatch: true, note: 'No item on the Import stock cover page matches. Do not say the stock is fine or zero: say nothing matched.' }
  }
  const n = Math.max(1, Math.min(limit || 20, 50))
  const inStock = picked.filter(r => r.stock > 0 && r.months_left !== null).sort((a, b) => a.months_left! - b.months_left!)
  const out = picked.filter(r => r.stock <= 0).sort((a, b) => (b.rate12 ?? 0) - (a.rate12 ?? 0))

  const bySupplier = new Map<string, { supplier: string; items: number; outOfStock: number; under3Months: number }>()
  for (const r of picked) {
    const s = bySupplier.get(r.supplier) ?? { supplier: r.supplier, items: 0, outOfStock: 0, under3Months: 0 }
    s.items++
    if (r.stock <= 0) s.outOfStock++
    else if (r.months_left !== null && r.months_left < 3) s.under3Months++
    bySupplier.set(r.supplier, s)
  }
  const suppliers = [...bySupplier.values()].sort((a, b) => b.outOfStock + b.under3Months - (a.outOfStock + a.under3Months) || b.items - a.items)

  return {
    ...(!want && hiddenSuppliers.length ? { hiddenSuppliers, hiddenNote: 'Suppliers hidden on the page are not included: say so, and that they can be asked about by name.' } : {}),
    note: 'Items that sold in the last 12 months. monthsLeft = months of cover at the current sales rate; goods on order or shipped are listed separately.',
    suppliers: suppliers.slice(0, 40),
    supplierCount: suppliers.length,
    items: inStock.slice(0, n).map(slim),
    outOfStock: out.slice(0, n).map(slim),
    outOfStockCount: out.length,
  }
}
