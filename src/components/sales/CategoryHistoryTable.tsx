import { SortTh, useSortedRows } from '../rnd/sortRows'
import { useLocale } from '../../context/LocaleContext'
import { formatCcDate, type CcHistory } from '../../lib/categoryControl'
import { companyLabel as rawCompanyLabel } from '../../lib/salesMetrics'
import type { LogicalCompany } from '../../types/dashboard'

const companyLabel = (c: string) => rawCompanyLabel(c as LogicalCompany)

const STATUS_KEY = {
  done: 'cc.status.done',
  failed: 'cc.status.failed',
  cancelled: 'cc.status.cancelled',
  rejected: 'cc.status.rejected',
} as const

/** Finished category actions, shared by the old tabs and the rules screen. */
export function CategoryHistoryTable({ rows }: { rows: CcHistory[] }) {
  const { t } = useLocale()
  const { sorted, sort, onSort } = useSortedRows<CcHistory>(
    rows,
    { co: r => companyLabel(r.co), sku: r => r.sku, name: r => r.name, action: r => r.action, status: r => r.status, at: r => r.at, error: r => r.error },
    null,
    ['co', 'sku', 'name', 'action', 'status', 'error'],
  )
  if (!rows.length) return <div className="err">{t('cc.history.empty')}</div>
  return (
    <div className="tw">
      <table>
        <thead>
          <tr>
            <SortTh label={t('cc.col.company')} k="co" left sort={sort} onSort={onSort} />
            <SortTh label="SKU" k="sku" left sort={sort} onSort={onSort} />
            <SortTh label={t('cc.col.name')} k="name" left sort={sort} onSort={onSort} />
            <SortTh label={t('cc.col.action')} k="action" left sort={sort} onSort={onSort} />
            <SortTh label={t('cc.col.status')} k="status" left sort={sort} onSort={onSort} />
            <SortTh label={t('cc.col.date')} k="at" sort={sort} onSort={onSort} />
            <SortTh label={t('cc.col.reason')} k="error" left sort={sort} onSort={onSort} />
          </tr>
        </thead>
        <tbody>
          {sorted.map(r => (
            <tr key={r.id}>
              <td>{companyLabel(r.co)}</td>
              <td>{r.sku}</td>
              <td title={r.name}>{r.name}</td>
              <td>{t(r.action === 'CLEAR' ? 'cc.action.clear' : 'cc.action.restore')}</td>
              <td>{t(STATUS_KEY[r.status])}</td>
              <td data-sv={r.at ?? ''}>{formatCcDate(r.at) || '—'}</td>
              <td>{r.error ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
