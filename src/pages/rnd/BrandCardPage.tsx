import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { ChartConfiguration } from 'chart.js'
import { HubChart, cssVar } from '../../components/oversite/hub/HubChart'
import { Kpi, PurchaseSearchBar } from '../../components/rnd/PurchaseSearch'
import { SortTh, useSortedRows } from '../../components/rnd/sortRows'
import { useDashboardAccess } from '../../context/DashboardAccessContext'
import { useLocale } from '../../context/LocaleContext'
import { usePreview } from '../../context/PreviewContext'
import { fetchBrandCard, fetchBrandList, matchBrands, type BrandCard } from '../../lib/brandCard'
import { fmtDate } from '../../lib/dates'
import { fmt0, fmt2 } from '../../lib/format'
import { fmtPct, marginOf } from '../../lib/grossMargin'
import { changeLabel, daysSince, lastMonthKeys, monthsOfCover, returnRate, throughLabel } from '../../lib/purchaseCards'
import type { LogicalCompany } from '../../types/dashboard'

const COMPANY_ORDER: LogicalCompany[] = ['pupik', 'mt', 'gold']

function Clients({ rows, company, showCost, empty }: { rows: BrandCard['topClients']; company: string; showCost: boolean; empty: string }) {
  const { t } = useLocale()
  const withMargin = useMemo(() => rows.map(r => ({ ...r, margin: marginOf(r, r.cash ?? 0).margin })), [rows])
  const { sorted, sort, onSort } = useSortedRows(
    withMargin,
    { client: r => r.name || r.id, qty: r => r.qty, cash: r => r.cash, margin: r => r.margin, months: r => r.months, last: r => r.last },
    { key: 'cash', dir: 'desc' },
    ['client'],
  )
  if (!rows.length) return <p className="status-msg">{empty}</p>
  return (
    <div className="tw">
      <table>
        <thead>
          <tr>
            <SortTh label={t('pc.col.client')} k="client" left sort={sort} onSort={onSort} />
            <SortTh label={t('pc.col.pieces')} k="qty" sort={sort} onSort={onSort} />
            <SortTh label={t('pc.col.cash')} k="cash" sort={sort} onSort={onSort} />
            {showCost ? <SortTh label={t('bc.col.margin')} k="margin" sort={sort} onSort={onSort} title={t('gm.hint')} /> : null}
            <SortTh label={t('pc.col.monthsBought')} k="months" sort={sort} onSort={onSort} />
            <SortTh label={t('pc.col.lastBought')} k="last" sort={sort} onSort={onSort} />
          </tr>
        </thead>
        <tbody>
          {sorted.map(r => (
            <tr key={r.id}>
              <td style={{ textAlign: 'left' }} title={r.name}>
                <Link to={`/rnd/client?co=${company}&id=${encodeURIComponent(r.id)}`}>{r.name || r.id}</Link> <small>{r.id}</small>
              </td>
              <td>{r.qty != null ? fmt0(r.qty) : '—'}</td>
              <td>{r.cash != null ? fmt0(r.cash) : '—'}</td>
              {showCost ? <td>{r.margin == null ? '—' : fmt0(r.margin)}</td> : null}
              <td>{r.months}</td>
              <td>{r.last ? fmtDate(r.last) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** R&D → Brand card: how one brand (supplier) of one company sells, what is in stock and what is on order. */
export function BrandCardPage() {
  const { t, monthNames } = useLocale()
  const { access } = useDashboardAccess()
  const { isPreviewing, previewUser } = usePreview()
  const asUser = isPreviewing ? (previewUser?.id ?? null) : null
  const [params, setParams] = useSearchParams()
  const companies = useMemo(() => COMPANY_ORDER.filter(c => access?.companies.includes(c)), [access?.companies])
  const paramCo = params.get('co') as LogicalCompany | null
  const company = (paramCo && companies.includes(paramCo) ? paramCo : companies[0]) as LogicalCompany | undefined
  const brand = params.get('brand')
  const [query, setQuery] = useState('')

  const list = useQuery({
    queryKey: ['brand-list', company, asUser],
    queryFn: () => fetchBrandList(company as string, asUser),
    enabled: !!company,
    staleTime: 5 * 60 * 1000,
  })
  const card = useQuery({
    queryKey: ['brand-card', company, brand, asUser],
    queryFn: () => fetchBrandCard(company as string, brand as string, asUser),
    enabled: !!company && !!brand,
    staleTime: 5 * 60 * 1000,
  })
  const data = card.data

  const found = useMemo(() => matchBrands(list.data ?? [], query), [list.data, query])
  const brandSort = useSortedRows(
    found,
    { brand: b => b.brand, items: b => b.items, stock: b => b.stock, cash: b => b.cash12 },
    { key: 'cash', dir: 'desc' },
    ['brand'],
  )
  const itemRows = useMemo(() => (data?.topItems ?? []).map(i => ({ ...i, margin: marginOf(i, i.cash).margin })), [data])
  const itemSort = useSortedRows(
    itemRows,
    { item: i => `${i.sku} ${i.name}`, qty: i => i.qty, cash: i => i.cash, margin: i => i.margin, stock: i => i.stock },
    { key: 'cash', dir: 'desc' },
    ['item'],
  )

  const chart = useMemo((): ChartConfiguration | null => {
    if (!data) return null
    const now = new Date()
    const keys = lastMonthKeys(now.getFullYear(), now.getMonth() + 1, 24)
    const byKey = new Map(data.months.map(m => [m.y * 12 + m.m, m]))
    const muted = cssVar('--muted')
    return {
      type: 'bar',
      data: {
        labels: keys.map(k => `${monthNames[k.m - 1]} ${String(k.y).slice(2)}`),
        datasets: [
          { label: t('pc.col.sold'), data: keys.map(k => byKey.get(k.y * 12 + k.m)?.sold ?? 0), backgroundColor: cssVar('--chart-c0'), borderRadius: 3 },
          { label: t('pc.col.returned'), data: keys.map(k => byKey.get(k.y * 12 + k.m)?.returned ?? 0), backgroundColor: cssVar('--chart-c3'), borderRadius: 3 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: muted } } },
        scales: {
          x: { ticks: { color: muted, maxRotation: 0, autoSkipPadding: 8 }, grid: { display: false } },
          y: { ticks: { color: muted }, grid: { color: cssVar('--bdr-s', '#2d3449') }, beginAtZero: true },
        },
      },
    }
  }, [data, t, monthNames])

  if (!company) return <p className="status-msg">{t('pc.noCompanies')}</p>

  const margin = marginOf({ cost: data?.cost12, covered: data?.covered12 }, data?.cash12 ?? 0)
  const rate = data ? returnRate(data.sold12, data.returned12) : null
  const cover = data ? monthsOfCover(data.stock, data.sold3) : null
  const since = data ? daysSince(data.last) : null
  const through = data?.vs ? throughLabel(data.vs.throughMonth, monthNames) : ''

  return (
    <div className="panel" style={{ padding: 16 }}>
      <h2 style={{ marginTop: 0 }}>{t('bc.title')}</h2>
      <PurchaseSearchBar
        companies={companies}
        company={company}
        onCompany={c => setParams({ co: c })}
        query={query}
        onQuery={v => {
          setQuery(v)
          if (brand) setParams({ co: company })
        }}
        placeholder={t('bc.placeholder')}
      />

      {!brand || !data ? (
        <>
          {list.isLoading ? <p className="status-msg">{t('pc.searching')}</p> : null}
          {list.error ? <p className="status-msg error">{(list.error as Error).message}</p> : null}
          {card.isLoading ? <p className="status-msg">{t('bc.loading')}</p> : null}
          {card.error ? <p className="status-msg error">{(card.error as Error).message}</p> : null}
          {list.data && !found.length ? <p className="status-msg">{t('bc.noMatch')}</p> : null}
          {found.length ? (
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <SortTh label={t('bc.col.brand')} k="brand" left sort={brandSort.sort} onSort={brandSort.onSort} />
                    <SortTh label={t('bc.col.items')} k="items" sort={brandSort.sort} onSort={brandSort.onSort} />
                    <SortTh label={t('bc.col.stock')} k="stock" sort={brandSort.sort} onSort={brandSort.onSort} />
                    <SortTh label={t('pc.col.netCashL12')} k="cash" sort={brandSort.sort} onSort={brandSort.onSort} />
                  </tr>
                </thead>
                <tbody>
                  {brandSort.sorted.map(b => (
                    <tr key={b.brand} style={{ cursor: 'pointer' }} onClick={() => setParams({ co: company, brand: b.brand })}>
                      <td style={{ textAlign: 'left' }}>
                        <Link to={`?co=${company}&brand=${encodeURIComponent(b.brand)}`}>{b.brand}</Link>
                      </td>
                      <td>{fmt0(b.items)}</td>
                      <td>{fmt0(b.stock)}</td>
                      <td>{b.cash12 != null ? fmt0(b.cash12) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>{data.brand}</h3>
            <small>{t('bc.itemsNote', { n: fmt0(data.itemsInStock), all: fmt0(data.items) })}</small>
            <button type="button" className="chip" onClick={() => setParams({ co: company })}>
              {t('bc.other')}
            </button>
          </div>
          {data.scoped ? <p className="sel-months-list" style={{ margin: '0 0 8px' }}>{t('bc.scoped')}</p> : null}

          <div className="hub-grid">
            <Kpi label={t('pc.item.inStock')} value={fmt0(data.stock)} note={cover == null ? t('pc.item.noSales3') : t('pc.item.cover', { n: cover.toFixed(1) })} tone={cover != null && cover < 1 ? 'amber' : undefined} />
            {data.showCost ? (
              <Kpi label={t('bc.stockValue')} value={data.stockValue == null ? '—' : fmt0(data.stockValue)} note={data.stockNoCost ? t('bc.stockValueNote', { n: fmt0(data.stockNoCost) }) : undefined} />
            ) : null}
            <Kpi label={t('pc.item.sold12')} value={fmt0(data.sold12)} note={t('pc.item.net3', { n: fmt0(data.sold3) })} tone="grn" />
            <Kpi label={t('pc.kpi.netCash12')} value={fmt0(data.cash12)} note={data.scoped ? t('pc.item.cashNoteScoped') : t('pc.item.cashNote')} hint={t('pc.item.cashHint')} tone="grn" />
            {data.showCost ? (
              <Kpi
                label={t('gm.kpi.margin') + ' — 12m'}
                value={margin.margin == null ? '—' : fmt0(margin.margin)}
                note={margin.pct == null ? t('gm.coverageNone') : t('gm.kpi.marginSub', { pct: fmtPct(margin.pct) })}
                hint={t('gm.hint')}
                tone={margin.margin != null && margin.margin < 0 ? 'amber' : undefined}
              />
            ) : null}
            <Kpi label={t('pc.kpi.returnRate')} value={rate == null ? '—' : `${(rate * 100).toFixed(1)}%`} note={t('pc.item.piecesReturned', { n: fmt0(data.returned12) })} tone={rate != null && rate > 0.15 ? 'amber' : undefined} />
            <Kpi label={t('pc.item.clients12')} value={fmt0(data.clients12)} note={since == null ? undefined : t('pc.item.lastSale', { days: since, date: fmtDate(data.last) })} />
            {data.vs ? (
              <>
                <Kpi
                  label={t('bc.cash', { through })}
                  value={fmt0(data.vs.cy.cash)}
                  note={t('pc.kpi.lastYearChange', { ly: fmt0(data.vs.ly.cash), chg: changeLabel(data.vs.cy.cash, data.vs.ly.cash, t('pc.new')) })}
                  tone={data.vs.cy.cash >= data.vs.ly.cash ? 'grn' : 'amber'}
                />
                <Kpi
                  label={t('bc.pieces', { through })}
                  value={fmt0(data.vs.cy.qty)}
                  note={t('pc.kpi.lastYearChange', { ly: fmt0(data.vs.ly.qty), chg: changeLabel(data.vs.cy.qty, data.vs.ly.qty, t('pc.new')) })}
                />
                <Kpi
                  label={t('pc.item.clientsThrough', { through })}
                  value={fmt0(data.vs.cy.clients)}
                  note={t('pc.kpi.lastYearChange', { ly: fmt0(data.vs.ly.clients), chg: changeLabel(data.vs.cy.clients, data.vs.ly.clients, t('pc.new')) })}
                />
              </>
            ) : null}

            <section className="hub-card hub-span-12">
              <div className="hub-card-hdr"><h3>{t('pc.item.soldReturnedTitle')}</h3></div>
              {chart ? <HubChart config={chart} height={240} label={t('pc.item.soldReturnedAria')} minWidth={560} /> : null}
            </section>

            <section className="hub-card hub-span-12">
              <div className="hub-card-hdr"><h3>{t('bc.topItems')}</h3></div>
              {itemRows.length ? (
                <div className="tw">
                  <table>
                    <thead>
                      <tr>
                        <SortTh label={t('pc.col.item')} k="item" left sort={itemSort.sort} onSort={itemSort.onSort} />
                        <SortTh label={t('pc.col.pieces')} k="qty" sort={itemSort.sort} onSort={itemSort.onSort} />
                        <SortTh label={t('pc.col.cash')} k="cash" sort={itemSort.sort} onSort={itemSort.onSort} />
                        {data.showCost ? <SortTh label={t('bc.col.margin')} k="margin" sort={itemSort.sort} onSort={itemSort.onSort} title={t('gm.hint')} /> : null}
                        <SortTh label={t('bc.col.stock')} k="stock" sort={itemSort.sort} onSort={itemSort.onSort} />
                      </tr>
                    </thead>
                    <tbody>
                      {itemSort.sorted.map(i => (
                        <tr key={i.sku}>
                          <td style={{ textAlign: 'left' }} title={i.name}>
                            <Link to={`/rnd/item?co=${company}&sku=${encodeURIComponent(i.sku)}`}>{i.sku}</Link> · {i.name}
                          </td>
                          <td>{fmt0(i.qty)}</td>
                          <td>{fmt0(i.cash)}</td>
                          {data.showCost ? <td>{i.margin == null ? '—' : fmt0(i.margin)}</td> : null}
                          <td>{fmt0(i.stock)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="status-msg">{t('bc.noItems')}</p>
              )}
            </section>

            <section className="hub-card hub-span-12">
              <div className="hub-card-hdr"><h3>{t('bc.topClients')}</h3></div>
              <Clients rows={data.topClients} company={company} showCost={data.showCost} empty={t('bc.noItems')} />
            </section>
            <section className="hub-card hub-span-12">
              <div className="hub-card-hdr">
                <h3>{t('pc.stopped')}</h3>
                <span className="hub-card-aside">{t('pc.stoppedAside')}</span>
              </div>
              <Clients rows={data.stopped} company={company} showCost={data.showCost} empty={t('bc.noStopped')} />
            </section>

            {!data.scoped ? (
              <section className="hub-card hub-span-12">
                <div className="hub-card-hdr">
                  <h3>{t('bc.orders')}</h3>
                  <span className="hub-card-aside">
                    {data.orderTotals.map(o => `${t(o.kind === 'B2' ? 'bc.ordered' : 'bc.shipped')}: ${fmt0(o.qty)}`).join(' · ')}
                    {data.orderTotals.reduce((a, o) => a + o.lines, 0) > data.orders.length ? ` · ${t('bc.ordersFirst', { n: data.orders.length })}` : ''}
                  </span>
                </div>
                {data.orders.length ? (
                  <>
                    <div className="tw" style={{ maxHeight: 420, overflow: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <th style={{ textAlign: 'left' }}>{t('pc.col.type')}</th>
                            <th style={{ textAlign: 'left' }}>{t('pc.col.item')}</th>
                            <th>{t('pc.col.pieces')}</th>
                            <th style={{ textAlign: 'left' }}>{t('pc.col.date')}</th>
                            <th style={{ textAlign: 'left' }}>{t('pc.col.document')}</th>
                            {data.showCost ? <th>{t('bc.price')}</th> : null}
                          </tr>
                        </thead>
                        <tbody>
                          {data.orders.map((o, i) => (
                            <tr key={`${o.kind}|${o.doc}|${o.sku}|${i}`}>
                              <td style={{ textAlign: 'left' }}>{t(o.kind === 'B2' ? 'bc.ordered' : 'bc.shipped')}</td>
                              <td style={{ textAlign: 'left' }} title={o.name ?? o.sku}>{o.sku} · {o.name}</td>
                              <td>{fmt0(o.qty)}</td>
                              <td style={{ textAlign: 'left' }}>
                                {t(o.kind === 'B2' ? 'bc.askedDate' : 'bc.invoiceDate')}: {o.date ? fmtDate(o.date) : t('bc.noDate')}
                              </td>
                              <td style={{ textAlign: 'left' }}>{o.doc ?? ''}</td>
                              {data.showCost ? <td>{o.price == null ? '—' : `${fmt2(o.price)} ${o.currency ?? ''}`}</td> : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="sel-months-list" style={{ margin: '8px 0 0' }}>{t('bc.ordersNote')}</p>
                  </>
                ) : (
                  <p className="status-msg">{t('bc.noOrders')}</p>
                )}
              </section>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
