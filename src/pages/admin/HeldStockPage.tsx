import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useDashboardAccess } from '../../context/DashboardAccessContext'
import { companyLabel } from '../../lib/salesMetrics'
import type { LogicalCompany } from '../../types/dashboard'
import { useLocale } from '../../context/LocaleContext'
import { fmtDateTime } from '../../lib/dates'
import { fetchHeldStock, heldView } from '../../lib/heldStock'

const COMPANY_ORDER: LogicalCompany[] = ['pupik', 'mt', 'gold']

export function HeldStockPage() {
  const { t, dir } = useLocale()
  // nothing kept after leaving the page: this list is for admins only
  const { access } = useDashboardAccess()
  const [params, setParams] = useSearchParams()
  const companies = COMPANY_ORDER.filter(c => access?.companies.includes(c))
  const paramCo = params.get('co') as LogicalCompany | null
  // Monkeytime first: it is the company with a held warehouse
  const company = paramCo && companies.includes(paramCo) ? paramCo : companies.includes('mt') ? 'mt' : companies[0]
  const q = useQuery({ queryKey: ['held-stock', company], queryFn: () => fetchHeldStock(company as string), enabled: !!company, gcTime: 0, refetchInterval: 300_000 })
  const view = q.data ? heldView(q.data.status) : null
  const rows = view === 'list' ? q.data!.rows : []
  const total = (k: 'qty_unalloc' | 'qty_alloc') => rows.reduce((s, r) => s + Number(r[k]), 0).toLocaleString()

  return (
    <div className="panel" style={{ padding: 16 }} dir={dir}>
      <h2 style={{ marginTop: 0 }}>{t('nav.adminHeldStock')}{company ? ` · ${companyLabel(company)}` : ''}</h2>
      <div className="flex flex-wrap gap-2" style={{ marginBottom: 8 }}>
        {companies.map(c => (
          <button key={c} type="button" className={`chip${c === company ? ' active' : ''}`} aria-pressed={c === company} onClick={() => setParams({ co: c })}>
            {companyLabel(c)}
          </button>
        ))}
      </div>
      <p className="sel-months-list" style={{ marginTop: 0 }}>{t('held.intro')}</p>
      {q.isLoading ? <p className="status-msg">{t('common.loading')}</p> : null}
      {q.error ? <p className="status-msg error">{(q.error as Error).message}</p> : null}
      {!company && access ? <p className="status-msg">{t('pc.noCompanies')}</p> : null}
      {view === 'untracked' ? <p className="status-msg">{t('held.untracked')}</p> : null}
      {view === 'none' ? <p className="status-msg">{t('held.none')}</p> : null}
      {view ? q.data?.status?.file_modified_at && <p>{t('held.asOf')}: <bdi>{fmtDateTime(q.data.status.file_modified_at)}</bdi></p> : null}
      {view === 'empty' ? <p className="status-msg">{t('held.empty')}</p> : null}
      {view === 'list' && (
        <div className="tw" style={{ marginTop: 8 }}>
          <table>
            <thead>
              <tr><th>{t('held.sku')}</th><th>{t('held.description')}</th><th>{t('held.available')}</th><th>{t('held.allocated')}</th></tr>
            </thead>
            <tbody>
              <tr style={{ fontWeight: 700 }}><td colSpan={2}>{t('held.total')} ({rows.length})</td><td>{total('qty_unalloc')}</td><td>{total('qty_alloc')}</td></tr>
              {rows.map(r => (
                <tr key={r.sku}>
                  <td><bdi>{r.sku}</bdi></td><td><bdi>{r.description}</bdi></td>
                  <td>{Number(r.qty_unalloc).toLocaleString()}</td><td>{Number(r.qty_alloc).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
