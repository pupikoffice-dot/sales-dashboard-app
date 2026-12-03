import { useMemo, useState } from 'react'
import { useLocale } from '../../../context/LocaleContext'
import { companyLabel } from '../../../lib/salesMetrics'
import {
  DATA_ITEMS,
  DATA_REPORTS_LAST_CHECKED,
  ERP_REPORTS,
  MAP_COMPANIES,
  confirmList,
  itemsForReport,
  sourceCompanies,
  type DataItem,
  type ItemArea,
  type ItemSource,
  type MapCompany,
} from '../../../lib/dataReportsMap'

type View = 'data' | 'report'

const AREAS: ItemArea[] = ['oversight', 'main', 'operations', 'rnd', 'admin']

/**
 * Admin -> tables -> Data reports: which ERP report feeds which dashboard data (and the reverse). Information only, kept by hand
 * in src/lib/dataReportsMap.ts.
 */
export function DataReportsPage() {
  const { t, dir, locale } = useLocale()
  const [view, setView] = useState<View>('data')
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<string | null>(null)

  const tx = (b: { en: string; he: string }) => (locale === 'he' ? b.he : b.en)
  const q = search.trim().toLowerCase()

  /** "all" when the link covers every company the report has, else "only Pupik, Monkeytime". */
  const companiesText = (list: MapCompany[], all: MapCompany[]) => {
    const same = list.length === all.length && all.every(c => list.includes(c))
    return same ? t('dr.allCompanies') : t('dr.onlyCompanies', { list: list.map(companyLabel).join(', ') })
  }

  const items = useMemo(() => {
    if (!q) return DATA_ITEMS
    return DATA_ITEMS.filter(i =>
      [i.name.en, i.name.he, i.where.en, i.where.he, ...i.sources.map(s => s.report)].some(x => x.toLowerCase().includes(q)),
    )
  }, [q])
  const reports = useMemo(() => {
    if (!q) return ERP_REPORTS
    return ERP_REPORTS.filter(r => [r.id, r.file, r.name.en, r.name.he, r.table].some(x => x.toLowerCase().includes(q)))
  }, [q])
  const confirms = useMemo(() => confirmList(), [])
  const pickedReport = ERP_REPORTS.find(r => r.id === picked) ?? null

  const confirmBadge = <span className="chip" style={{ marginInlineStart: 6, fontSize: 11 }}>{t('dr.toConfirm')}</span>

  const sourceChips = (item: DataItem) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {item.sources.map((s: ItemSource) => {
        const rep = ERP_REPORTS.find(r => r.id === s.report)
        return (
          <button
            key={s.report}
            type="button"
            className="chip"
            style={{ textAlign: 'start' }}
            title={`${rep ? tx(rep.name) : ''}\n${tx(s.role)}\n${companiesText(sourceCompanies(s), MAP_COMPANIES)}`}
            onClick={() => { setPicked(s.report); setView('report') }}
          >
            <strong>{s.report}</strong>
            <span style={{ opacity: 0.8 }}> {tx(s.role)}</span>
            {s.companies ? <small> ({companiesText(s.companies, rep?.companies ?? [])})</small> : null}
            {s.confirm ? confirmBadge : null}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="page" dir={dir}>
      <h2>{t('dr.title')}</h2>
      <p>{t('dr.intro')}</p>
      <p>
        <strong>{t('dr.lastChecked', { date: DATA_REPORTS_LAST_CHECKED })}</strong>
        {' · '}
        <small>{t('dr.handMade')}</small>
      </p>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <button type="button" className={`chip${view === 'data' ? ' active' : ''}`} onClick={() => setView('data')}>{t('dr.viewByData')}</button>
        <button type="button" className={`chip${view === 'report' ? ' active' : ''}`} onClick={() => setView('report')}>{t('dr.viewByReport')}</button>
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('dr.search')} style={{ minWidth: 180 }} />
      </div>

      {view === 'data' ? (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th style={{ textAlign: 'start' }}>{t('dr.colData')}</th>
                <th style={{ textAlign: 'start' }}>{t('dr.colWhere')}</th>
                <th style={{ textAlign: 'start' }}>{t('dr.colReports')}</th>
              </tr>
            </thead>
            <tbody>
              {AREAS.map(area => {
                const rows = items.filter(i => i.area === area)
                if (rows.length === 0) return null
                return [
                  <tr key={`h-${area}`}>
                    <td colSpan={3} style={{ textAlign: 'start', fontWeight: 700 }}>{t(`dr.area.${area}`)}</td>
                  </tr>,
                  ...rows.map(item => (
                    <tr key={item.id}>
                      <td style={{ textAlign: 'start', verticalAlign: 'top' }}>{tx(item.name)}</td>
                      <td style={{ textAlign: 'start', verticalAlign: 'top' }}><small>{tx(item.where)}</small></td>
                      <td style={{ textAlign: 'start' }}>{sourceChips(item)}</td>
                    </tr>
                  )),
                ]
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p><small>{t('dr.clickHint')}</small></p>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th style={{ textAlign: 'start' }}>{t('dr.colReport')}</th>
                  <th style={{ textAlign: 'start' }}>{t('dr.colWhat')}</th>
                  <th style={{ textAlign: 'start' }}>{t('dr.colFile')}</th>
                  <th style={{ textAlign: 'start' }}>{t('dr.colCompanies')}</th>
                  <th style={{ textAlign: 'start' }}>{t('dr.colTable')}</th>
                  <th style={{ textAlign: 'start' }}>{t('dr.colFeeds')}</th>
                </tr>
              </thead>
              <tbody>
                {reports.map(r => (
                  <tr
                    key={r.id}
                    style={{ cursor: 'pointer', fontWeight: r.id === picked ? 700 : undefined }}
                    onClick={() => setPicked(r.id === picked ? null : r.id)}
                  >
                    <td style={{ textAlign: 'start', verticalAlign: 'top' }}>{r.id}{r.confirm ? confirmBadge : null}</td>
                    <td style={{ textAlign: 'start', verticalAlign: 'top' }}>{tx(r.name)}</td>
                    <td style={{ textAlign: 'start', verticalAlign: 'top' }}><small dir="ltr">{r.file}</small></td>
                    <td style={{ textAlign: 'start', verticalAlign: 'top' }}>
                      <small>{companiesText(r.companies, MAP_COMPANIES)}</small>
                    </td>
                    <td style={{ textAlign: 'start', verticalAlign: 'top' }}><small dir="ltr">{r.table}</small></td>
                    <td style={{ textAlign: 'start', verticalAlign: 'top' }}><small>{t('dr.itemsCount', { n: itemsForReport(r.id).length })}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pickedReport ? (
            <section className="hub-card" style={{ marginTop: 16 }}>
              <div className="hub-card-hdr">
                <h3>{t('dr.feedsTitle', { id: pickedReport.id })}</h3>
                <button type="button" className="chip" onClick={() => setPicked(null)}>{t('dr.close')}</button>
              </div>
              <p><small>{tx(pickedReport.name)}</small></p>
              {pickedReport.confirm ? <p><small>{t('dr.toConfirm')}: {tx(pickedReport.confirm)}</small></p> : null}
              {itemsForReport(pickedReport.id).length === 0 ? <p className="status-msg">{t('dr.feedsNone')}</p> : (
                <div className="tw">
                  <table>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'start' }}>{t('dr.colData')}</th>
                        <th style={{ textAlign: 'start' }}>{t('dr.colWhere')}</th>
                        <th style={{ textAlign: 'start' }}>{t('dr.contributes')}</th>
                        <th style={{ textAlign: 'start' }}>{t('dr.colCompanies')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {itemsForReport(pickedReport.id).map(({ item, source }) => (
                        <tr key={item.id}>
                          <td style={{ textAlign: 'start', verticalAlign: 'top' }}>{tx(item.name)}</td>
                          <td style={{ textAlign: 'start', verticalAlign: 'top' }}><small>{tx(item.where)}</small></td>
                          <td style={{ textAlign: 'start', verticalAlign: 'top' }}>{tx(source.role)}{source.confirm ? confirmBadge : null}</td>
                          <td style={{ textAlign: 'start', verticalAlign: 'top' }}>
                            <small>{companiesText(sourceCompanies(source), MAP_COMPANIES)}</small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}
        </>
      )}

      <details style={{ marginTop: 20 }}>
        <summary>{t('dr.confirmTitle')} ({confirms.length})</summary>
        {confirms.length === 0 ? <p>{t('dr.confirmNone')}</p> : (
          <ul>
            {confirms.map(c => <li key={c.ref}><strong>{c.ref}</strong>: <small>{locale === 'he' ? c.he : c.en}</small></li>)}
          </ul>
        )}
      </details>
    </div>
  )
}
