import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { fmtDateTime } from '../../../lib/dates'
import { fetchDbRules, fetchFileObservations } from '../../../lib/timeReportsApi'
import {
  buildRows, companyName, dayName, daysPreset, isActiveRow, sortRows, wantedFiles, WEEKDAYS,
  type Cadence, type ReportRow, type ScheduleSource, type Status, type Weekday,
} from '../../../lib/timeReports'
import type { MessageKey } from '../../../i18n/types'

const STATUS_COLOUR: Record<Status, string> = {
  ok: '#2e7d32', late: '#c62828', never: '#c62828', unknown: '#9e9e9e', frozen: '#9e9e9e', stopped: '#9e9e9e', unplanned: '#ed8c00',
}
const SOURCE_KEY: Record<ScheduleSource, MessageKey | null> = {
  taskApp: 'timeReports.src.taskApp', docs: 'timeReports.src.docs', manual: 'timeReports.src.manual', none: null,
}

/** Admin -> Tables -> Time reports: how often each ERP report is planned to run, and whether its last file arrived. */
export function TimeReportsPage() {
  const { t } = useLocale()
  const [problemsOnly, setProblemsOnly] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const rules = useQuery({ queryKey: ['time-reports-rules'], queryFn: fetchDbRules })
  const files = useMemo(() => (rules.data ? wantedFiles(rules.data) : []), [rules.data])
  const obs = useQuery({
    queryKey: ['time-reports-observations', files],
    queryFn: () => fetchFileObservations(files),
    enabled: !!rules.data,
    refetchInterval: 5 * 60_000,
  })

  const rows = useMemo(
    () => (rules.data && obs.data ? sortRows(buildRows(rules.data, obs.data, now)) : []),
    [rules.data, obs.data, now],
  )
  const syncHasData = (obs.data ?? []).some(o => o.last_seen_at !== null)

  const main = rows.filter(isActiveRow)
  const history = rows.filter(r => !isActiveRow(r))
  const shown = (showHistory ? rows : main).filter(r => !problemsOnly || r.status === 'late' || r.status === 'never')
  const count = (s: Status) => main.filter(r => r.status === s).length

  function days(list: Weekday[]): string {
    const p = daysPreset(list)
    if (p) return t(`timeReports.days.${p}` as MessageKey)
    return WEEKDAYS.filter(d => list.includes(d)).map(d => t(dayName(d))).join(', ')
  }
  function frequency(c: Cadence | null): string {
    if (!c) return t('timeReports.freq.none')
    switch (c.kind) {
      case 'interval': return t('timeReports.freq.interval', { n: c.everyMin, from: c.from, to: c.to, days: days(c.days) })
      case 'daily':
        return c.days.length === 1
          ? t('timeReports.freq.weekly', { days: days(c.days), times: c.times.join(', ') })
          : t('timeReports.freq.daily', { times: c.times.join(', '), days: days(c.days) })
      case 'manual': return t('timeReports.freq.manual', { n: c.maxAgeDays })
      case 'frozen': return t('timeReports.freq.frozen')
      case 'stopped': return t('timeReports.freq.stopped')
    }
  }
  const when = (ms: number | null) => (ms === null ? null : fmtDateTime(new Date(ms)))

  if (rules.isLoading || obs.isLoading) return <p className="status-msg p-6">{t('common.loading')}</p>
  const err = rules.error ?? obs.error
  if (err) return <p className="status-msg error p-6">{t('timeReports.error', { message: err instanceof Error ? err.message : String(err) })}</p>

  return (
    <div className="p-4 space-y-4">
      <div>
        <h1 className="text-xl font-semibold">{t('timeReports.title')}</h1>
        <p className="text-sm text-gray-500" style={{ maxWidth: 820 }}>{t('timeReports.intro')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span style={{ color: STATUS_COLOUR.late, fontWeight: 600 }}>{t('timeReports.summary.late', { n: count('late') + count('never') })}</span>
        <span style={{ color: STATUS_COLOUR.ok }}>{t('timeReports.summary.ok', { n: count('ok') })}</span>
        <span className="text-gray-500">{t('timeReports.summary.other', { n: count('unknown') + count('unplanned') })}</span>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={problemsOnly} onChange={e => setProblemsOnly(e.target.checked)} />
          {t('timeReports.filter.problems')}
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={showHistory} onChange={e => setShowHistory(e.target.checked)} />
          {t('timeReports.filter.history', { n: history.length })}
        </label>
      </div>

      {!syncHasData && <p className="text-sm" style={{ color: STATUS_COLOUR.unplanned }}>{t('timeReports.noSyncData')}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-500">
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.report')}</th>
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.company')}</th>
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.frequency')}</th>
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.scheduler')}</th>
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.saved')}</th>
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.loaded')}</th>
              <th style={{ textAlign: 'start' }} title={t('timeReports.col.changesTip')}>{t('timeReports.col.changes')}</th>
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.status')}</th>
              <th style={{ textAlign: 'start' }}>{t('timeReports.col.next')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={9} className="text-gray-500 p-2">{t('timeReports.empty')}</td></tr>
            )}
            {shown.map(r => <Row key={r.id} r={r} frequency={frequency(r.cadence)} when={when} />)}
          </tbody>
        </table>
      </div>

      <div className="text-xs text-gray-500 space-y-1" style={{ maxWidth: 820 }}>
        <p>{t('timeReports.foot.late')}</p>
        <p>{t('timeReports.foot.loader')}</p>
        <p>{t('timeReports.foot.sources')}</p>
        <p>{t('timeReports.foot.times')}</p>
      </div>
    </div>
  )
}

function Row({ r, frequency, when }: { r: ReportRow; frequency: string; when: (ms: number | null) => string | null }) {
  const { t } = useLocale()
  const unknown = t('timeReports.unknownValue')
  const srcKey = SOURCE_KEY[r.source]
  const saved = when(r.savedAt)
  const loaded = when(r.loadedAt)
  const next = when(r.nextAt)
  return (
    <tr className="border-t align-top">
      <td className="pr-3 py-1">
        <div>{r.labelKey ? t(r.labelKey) : r.fallbackLabel}</div>
        <div className="text-xs text-gray-500" dir="ltr" style={{ textAlign: 'start' }}>{r.file}</div>
      </td>
      <td className="pr-3 py-1">{companyName(r.company)}</td>
      <td className="pr-3 py-1">
        <bdi title={r.note ?? undefined}>{frequency}</bdi>
        {srcKey && (
          <div className="text-xs" style={{ color: r.source === 'docs' ? STATUS_COLOUR.unplanned : '#6b7280' }}>{t(srcKey)}</div>
        )}
      </td>
      <td className="pr-3 py-1 text-xs" dir="ltr" style={{ textAlign: 'start' }}>{r.scheduler}</td>
      <td className="pr-3 py-1" dir="ltr" style={{ textAlign: 'start' }}>{saved ?? unknown}</td>
      <td className="pr-3 py-1" dir="ltr" style={{ textAlign: 'start' }}>
        {loaded ?? (r.savedAt === null ? unknown : '-')}
        {loaded && r.rowsLoaded !== null && <span className="text-xs text-gray-500"> ({r.rowsLoaded})</span>}
      </td>
      <td className="pr-3 py-1">{r.savedAt === null ? '-' : r.saves30}</td>
      <td className="pr-3 py-1" style={{ color: STATUS_COLOUR[r.status], fontWeight: r.status === 'late' || r.status === 'never' ? 600 : 400 }}>
        {t(`timeReports.status.${r.status}` as MessageKey)}
      </td>
      <td className="py-1" dir="ltr" style={{ textAlign: 'start' }}>{next ?? '-'}</td>
    </tr>
  )
}
