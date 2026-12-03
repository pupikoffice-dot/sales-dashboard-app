import { useQuery } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { companyLabel } from '../../../lib/salesMetrics'
import { COMPANIES_WITH_REASONS, listReturnReasons, reasonsOfCompany } from '../../../lib/returnReasons'
import type { LogicalCompany } from '../../../types/dashboard'
import { ReturnUsesSection } from './ReturnUsesSection'

const COMPANIES: LogicalCompany[] = ['pupik', 'mt', 'grow', 'gold']

/** Admin - tables > Return reasons: (1) the reasons table per company, (2) the "uses of returns" table. */
export function ReturnReasonsPage() {
  const { t, dir } = useLocale()
  const reasons = useQuery({ queryKey: ['admin-return-reasons'], queryFn: listReturnReasons })
  const rows = reasons.data ?? []

  return (
    <div className="panel" style={{ padding: 16 }} dir={dir}>
      <h2 style={{ marginTop: 0 }}>{t('nav.adminReturnReasons')}</h2>
      <p className="sel-months-list" style={{ marginTop: 0 }}>{t('returnReasons.intro')}</p>
      {reasons.isLoading ? <p className="status-msg">…</p> : null}
      {reasons.error ? <p className="status-msg error">{(reasons.error as Error).message}</p> : null}

      {COMPANIES.map(company => {
        const list = reasonsOfCompany(rows, company)
        const hasReasons = COMPANIES_WITH_REASONS.includes(company)
        return (
          <section key={company} style={{ marginBottom: 20 }}>
            <h3>{companyLabel(company)}</h3>
            {!hasReasons && !list.length ? (
              <p className="status-msg">{t('returnReasons.none')}</p>
            ) : (
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>{t('returnReasons.code')}</th>
                      <th>{t('returnReasons.name')}</th>
                      <th>{t('returnReasons.lines')}</th>
                      <th>{t('returnReasons.counts')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map(r => (
                      <tr key={r.code}>
                        <td>{r.code}</td>
                        <td style={{ textAlign: 'start' }}>{r.name}</td>
                        <td>{r.line_count}</td>
                        <td>
                          {r.counts_as_return === null ? '—' : r.counts_as_return ? t('returnReasons.yes') : t('returnReasons.no')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )
      })}

      <ReturnUsesSection />
    </div>
  )
}
