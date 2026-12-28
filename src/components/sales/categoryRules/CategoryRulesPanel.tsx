import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { approveHeldBatch, filterControlRows, type CcHeld, type CcHistory } from '../../../lib/categoryControl'
import { formatStockTime, type CategoryRules } from '../../../lib/categoryRules'
import { fmt0 } from '../../../lib/format'
import { matchesSearch } from '../../../lib/salesSearch'
import { companyLabel as rawCompanyLabel } from '../../../lib/salesMetrics'
import type { LogicalCompany } from '../../../types/dashboard'
import { CategoryHistoryTable } from '../CategoryHistoryTable'
import { InquirySection } from './InquirySection'
import { KeepSection } from './KeepSection'
import { RemoveList, UpdateLists } from './UpdateLists'

type Tab = 'update' | 'needs' | 'remove' | 'keep' | 'history'

/** Run one change, show its message and reload the lists. */
export type RunJob = (job: () => Promise<string>) => void

interface Props {
  /** A company that has rules. */
  company: string
  searchQuery: string
  data: CategoryRules
  history: CcHistory[]
  held: CcHeld[]
  onChanged: () => void
}

export function CategoryRulesPanel({ company, searchQuery, data, history, held, onChanged }: Props) {
  const { t } = useLocale()
  const [tab, setTab] = useState<Tab>('update')
  const [msg, setMsg] = useState<string | null>(null)
  const run = useMutation({
    mutationFn: async (job: () => Promise<string>) => job(),
    onSuccess: m => {
      setMsg(m)
      onChanged()
    },
    onError: e => setMsg(t('cc.error', { msg: (e as Error).message })),
  })
  const start: RunJob = job => run.mutate(job)
  const busy = run.isPending
  const label = rawCompanyLabel(company as LogicalCompany)

  const update = filterControlRows(data.update, company, searchQuery, r => [r.category, r.code])
  const proposals = filterControlRows(data.proposals, company, searchQuery, r => [r.category, r.from])
  const removals = filterControlRows(data.removals, company, searchQuery, r => [r.from])
  const inquiry = data.inquiry.filter(r => r.co === company)
  const numbers = data.numbers.filter(r => r.co === company)
  const keeps = data.keeps.filter(r => r.co === company && matchesSearch(searchQuery, r.value, r.note ?? ''))
  const past = filterControlRows(history, company, searchQuery, r => [r.from, r.to])

  const tabs: [Tab, string, number][] = [
    ['update', t('ccr.tab.update'), update.length + proposals.length],
    ['needs', t('ccr.tab.needs'), inquiry.length],
    ['remove', t('ccr.tab.remove'), removals.length],
    ['keep', t('ccr.tab.keep'), keeps.length],
    ['history', t('ccr.tab.history'), past.length],
  ]
  const time = formatStockTime(data.stockSnapshot)

  return (
    <div>
      <p style={{ margin: '10px 0 4px', opacity: 0.8, maxWidth: 900 }}>{t('ccr.intro')}</p>
      <div style={{ margin: '4px 0', opacity: 0.8 }}>{time ? t('ccr.stockData', { time }) : t('ccr.noStockData')}</div>

      {held
        .filter(h => h.co === company)
        .map(h => (
          <div key={h.id} className="err" role="alert" style={{ margin: '8px 0' }}>
            <b>{label}</b>: {t('ccr.held', { restores: fmt0(h.newRestores), removals: fmt0(h.newRemovals), limit: String(h.threshold) })}{' '}
            {h.status === 'approved' ? (
              <b>{t('cc.heldApproved')}</b>
            ) : data.canApprove ? (
              <button
                type="button"
                className="dl-btn"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t('ccr.confirm.approve', { co: label })))
                    start(async () => {
                      await approveHeldBatch(h.id)
                      return t('cc.approved')
                    })
                }}
              >
                {t('cc.approve')}
              </button>
            ) : (
              <span>{t('cc.heldWait')}</span>
            )}
          </div>
        ))}

      <div role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
        {tabs.map(([k, text, count]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className="sbar-search"
            style={tab === k ? { fontWeight: 700, outline: '2px solid currentColor' } : undefined}
            onClick={() => {
              setTab(k)
              setMsg(null)
            }}
          >
            {text} ({fmt0(count)})
          </button>
        ))}
      </div>
      {msg && (
        <div role="status" style={{ margin: '6px 0', fontWeight: 600 }}>
          {msg}
        </div>
      )}
      {!data.canWrite && <div style={{ margin: '6px 0', opacity: 0.7 }}>{t('cc.readOnly')}</div>}

      {tab === 'update' && <UpdateLists company={company} rows={update} proposals={proposals} canWrite={data.canWrite} busy={busy} run={start} />}
      {tab === 'needs' && <InquirySection company={company} rows={inquiry} numbers={numbers} canApprove={data.canApprove} busy={busy} run={start} />}
      {tab === 'remove' && (
        <RemoveList company={company} rows={removals} canWrite={data.canWrite} canApprove={data.canApprove} busy={busy} run={start} />
      )}
      {tab === 'keep' && <KeepSection company={company} rows={keeps} canWrite={data.canWrite} canApprove={data.canApprove} busy={busy} run={start} />}
      {tab === 'history' && <CategoryHistoryTable rows={past} />}
    </div>
  )
}
