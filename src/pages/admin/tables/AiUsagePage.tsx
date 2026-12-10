import { useQuery } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { fetchUsageByUser, fmtCost, fmtTokens, PERIODS, type Period, type UsageCell } from '../../../lib/aiUsageByUser'
import type { MessageKey } from '../../../i18n/types'

const PERIOD_KEY: Record<Period, MessageKey> = {
  this_month: 'aiUsage.period.thisMonth', last_month: 'aiUsage.period.lastMonth', last_3_months: 'aiUsage.period.last3',
  year: 'aiUsage.period.year', all: 'aiUsage.period.all',
}
const num: React.CSSProperties = { textAlign: 'end', padding: '3px 8px', whiteSpace: 'nowrap' }
const edge: React.CSSProperties = { borderInlineStart: '1px solid var(--border, #8884)' }

/** Admin -> Tables -> AI usage: how each user has used the AI assistant (times, text volume, cost) over five periods. */
export function AiUsagePage() {
  const { t } = useLocale()
  const q = useQuery({ queryKey: ['ai-usage-by-user'], queryFn: fetchUsageByUser })

  if (q.isLoading) return <p className="status-msg p-6">{t('common.loading')}</p>
  if (q.error) return <p className="status-msg error p-6">{t('aiUsage.error', { message: q.error instanceof Error ? q.error.message : String(q.error) })}</p>
  const { users, total, models } = q.data!

  const cells = (c: UsageCell, bold = false) => (
    <>
      <td style={{ ...num, ...edge, fontWeight: bold ? 700 : undefined }}>{c.questions}</td>
      <td style={{ ...num, fontWeight: bold ? 700 : undefined }} title={`${c.tokens.toLocaleString()} tokens`}>{fmtTokens(c.tokens)}</td>
      <td style={{ ...num, fontWeight: bold ? 700 : undefined }}>{fmtCost(c.cost)}</td>
    </>
  )

  return (
    <div className="p-6">
      <h1 style={{ marginTop: 0 }}>{t('aiUsage.title')}</h1>
      <p style={{ color: '#6b7280' }}>{t('aiUsage.intro')}</p>
      {users.length === 0 ? <p>{t('aiUsage.none')}</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th rowSpan={2} style={{ textAlign: 'start', padding: '3px 8px' }}>{t('aiUsage.col.user')}</th>
                {PERIODS.map(p => <th key={p} colSpan={3} style={{ ...edge, padding: '3px 8px', textAlign: 'center' }}>{t(PERIOD_KEY[p])}</th>)}
              </tr>
              <tr style={{ fontSize: '0.85em', color: '#6b7280' }}>
                {PERIODS.map(p => (
                  <FragmentHeads key={p} used={t('aiUsage.col.used')} data={t('aiUsage.col.data')} cost={t('aiUsage.col.cost')} />
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <FragmentCells key={u.userId}>
                  <tr style={{ borderTop: '1px solid var(--border, #8882)' }}>
                    <td style={{ padding: '3px 8px', fontWeight: 600 }}>{u.name}</td>
                    {PERIODS.map(p => <FragmentCells key={p}>{cells(u.cells[p])}</FragmentCells>)}
                  </tr>
                  {(models.get(u.userId) ?? []).map(m => (
                    <tr key={m.model} style={{ fontSize: '0.9em', color: '#6b7280' }}>
                      <td style={{ padding: '2px 8px', paddingInlineStart: 24 }}>{m.model}</td>
                      {PERIODS.map(p => <FragmentCells key={p}>{cells(m.cells[p])}</FragmentCells>)}
                    </tr>
                  ))}
                </FragmentCells>
              ))}
              <tr style={{ borderTop: '2px solid var(--border, #8884)' }}>
                <td style={{ padding: '3px 8px', fontWeight: 700 }}>{t('aiUsage.total')}</td>
                {PERIODS.map(p => <FragmentCells key={p}>{cells(total[p], true)}</FragmentCells>)}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p style={{ color: '#6b7280', fontSize: '0.85em', marginTop: 12 }}>{t('aiUsage.footnote')}</p>
    </div>
  )
}

function FragmentCells({ children }: { children: React.ReactNode }) { return <>{children}</> }
function FragmentHeads({ used, data, cost }: { used: string; data: string; cost: string }) {
  return (
    <>
      <th style={{ ...num, ...edge, fontWeight: 400 }}>{used}</th>
      <th style={{ ...num, fontWeight: 400 }}>{data}</th>
      <th style={{ ...num, fontWeight: 400 }}>{cost}</th>
    </>
  )
}
