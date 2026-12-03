import { Fragment, useState } from 'react'
import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { companyLabel } from '../../../lib/salesMetrics'
import { changedCount, effectiveCounts, fetchReturnUses, saveReturnUse, type ReturnUse, type ReturnReason } from '../../../lib/returnUses'
import type { LogicalCompany } from '../../../types/dashboard'
import type { MessageKey } from '../../../i18n/types'

const COMPANIES: LogicalCompany[] = ['pupik', 'mt', 'grow', 'gold']
const QUERY_KEY = ['admin-return-uses']
const STATUS_KEY: Record<ReturnUse['status'], MessageKey> = {
  wired: 'returnUses.status.wired',
  unaffected: 'returnUses.status.unaffected',
  not_controlled: 'returnUses.status.not_controlled',
}

/**
 * Return reasons tab > "Uses of returns": one row per place that shows return data. Opening a row shows the document types
 * and the reasons of the chosen company; each reason has a checkbox "counts as a return in this place". Ticks are only
 * drafted on the page; the Save button writes all the differences and then reloads the open cards and pages once (the
 * database computes each place's figures from these settings, so a save takes effect at once).
 */
export function ReturnUsesSection() {
  const { t, locale, dir } = useLocale()
  const qc = useQueryClient()
  const [company, setCompany] = useState<LogicalCompany>('pupik')
  const [openUse, setOpenUse] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const he = locale === 'he'

  const q = useQuery({ queryKey: QUERY_KEY, queryFn: fetchReturnUses })
  const data = q.data
  const reasons: ReturnReason[] = data?.reasons[company] ?? []

  // Ticks are kept here until "Save": key = company|use|code, value = the wanted setting (only entries that differ from the saved one).
  const [draft, setDraft] = useState<Record<string, boolean>>({})
  const keyOf = (c: string, use: string, code: string) => `${c}\u0001${use}\u0001${code}`
  const draftCount = Object.keys(draft).length

  const save = useMutation({
    mutationFn: async (changes: Array<{ company: string; use: string; code: string; counts: boolean }>) => {
      for (const c of changes) await saveReturnUse(c.company, c.use, c.code, c.counts)
    },
    onMutate: () => setMsg(t('returnUses.saving')),
    onSuccess: async () => {
      setDraft({})
      setMsg(t('returnUses.updating'))
      // the table first, then every open card / page that shows returns re-reads its figures (once, for all the changes)
      await qc.invalidateQueries({ queryKey: QUERY_KEY })
      await qc.invalidateQueries({ predicate: query => query.queryKey[0] !== QUERY_KEY[0] })
      setMsg(t('returnUses.saved'))
    },
    onError: async e => {
      // some changes may already be saved: reload the table, keep the ticks the user made so they can retry
      await qc.invalidateQueries({ queryKey: QUERY_KEY })
      setMsg((e as Error).message)
    },
  })

  function setTick(use: string, reason: ReturnReason, wanted: boolean) {
    if (!data) return
    const saved = effectiveCounts(data.settings, company, use, reason)
    const k = keyOf(company, use, reason.code)
    setMsg(null)
    setDraft(d => {
      const next = { ...d }
      if (wanted === saved) delete next[k]
      else next[k] = wanted
      return next
    })
  }

  function saveAll() {
    save.mutate(
      Object.entries(draft).map(([k, counts]) => {
        const [c, use, code] = k.split('\u0001')
        return { company: c, use, code, counts }
      }),
    )
  }
  const refetching = useIsFetching() > 0 && save.isSuccess

  if (q.isLoading) return <p className="status-msg">{t('common.loading')}</p>
  if (q.error) return <p className="status-msg error">{(q.error as Error).message}</p>
  if (!data || data.uses.length === 0) return <p className="status-msg">{t('returnUses.denied')}</p>

  const label = (u: ReturnUse) => (he ? u.label_he : u.label_en)

  return (
    <section className="panel" style={{ padding: 16, marginTop: 24 }} dir={dir}>
      <h3 style={{ marginTop: 0 }}>{t('returnUses.title')}</h3>
      <p className="sel-months-list" style={{ marginTop: 0 }}>{t('returnUses.intro')}</p>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {COMPANIES.map(c => (
          <button key={c} type="button" className={c === company ? 'chip active' : 'chip'} onClick={() => setCompany(c)}>
            {companyLabel(c)}
          </button>
        ))}
        <button type="button" className="chip active" disabled={draftCount === 0 || save.isPending} onClick={saveAll}>
          {t('returnUses.save', { n: draftCount })}
        </button>
        <button type="button" className="chip" disabled={draftCount === 0 || save.isPending} onClick={() => { setDraft({}); setMsg(null) }}>
          {t('returnUses.discard')}
        </button>
        {draftCount > 0 && !save.isPending ? <span role="status" style={{ alignSelf: 'center' }}>{t('returnUses.unsaved', { n: draftCount })}</span> : null}
        {msg ? <span role="status" style={{ alignSelf: 'center' }}>{refetching ? t('returnUses.updating') : msg}</span> : null}
      </div>

      <div className="tw">
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: 'start' }}>{t('returnUses.col.place')}</th>
              <th style={{ textAlign: 'start' }}>{t('returnUses.col.where')}</th>
              <th style={{ textAlign: 'start' }}>{t('returnUses.col.status')}</th>
            </tr>
          </thead>
          <tbody>
            {data.uses.map(u => {
              const isOpen = openUse === u.use_id
              const changed = changedCount(data.settings, company, u.use_id)
              return (
                <Fragment key={u.use_id}>
                  <tr
                    style={{ cursor: 'pointer', fontWeight: isOpen ? 700 : undefined }}
                    onClick={() => setOpenUse(isOpen ? null : u.use_id)}
                    aria-expanded={isOpen}
                  >
                    <td style={{ textAlign: 'start' }}>{isOpen ? '▾ ' : '▸ '}{label(u)}</td>
                    <td style={{ textAlign: 'start' }}><small>{he ? u.where_he : u.where_en}</small></td>
                    <td style={{ textAlign: 'start' }}>
                      {t(STATUS_KEY[u.status])}
                      {changed > 0 ? <small> · {t('returnUses.changed', { n: changed })}</small> : null}
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr>
                      <td colSpan={3} style={{ textAlign: 'start' }}>
                        {u.status !== 'wired' ? (
                          <p style={{ margin: 8 }}>{he ? u.note_he : u.note_en}</p>
                        ) : (
                          <div style={{ padding: 8 }}>
                            <strong>{t('returnUses.docTypes')}</strong>
                            <div>
                              <label><input type="checkbox" checked disabled /> {t('returnUses.doc14')}</label>
                            </div>
                            <div>
                              <label><input type="checkbox" checked={false} disabled /> {t('returnUses.doc18')}</label>
                              <small> — {t('returnUses.doc18Note')}</small>
                            </div>
                            <p style={{ marginBottom: 4 }}><strong>{t('returnUses.reasons')}</strong></p>
                            <p style={{ marginTop: 0 }}><small>{t('returnUses.reasonsHelp')}</small></p>
                            {reasons.length === 0 ? <p>{t('returnUses.empty')}</p> : null}
                            {reasons.map(r => {
                              const k = keyOf(company, u.use_id, r.code)
                              const on = k in draft ? draft[k] : effectiveCounts(data.settings, company, u.use_id, r)
                              return (
                                <div key={r.code || 'none'} style={k in draft ? { background: 'rgba(255, 193, 7, 0.15)' } : undefined}>
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={on}
                                      disabled={save.isPending}
                                      onChange={e => setTick(u.use_id, r, e.target.checked)}
                                    />{' '}
                                    {r.code === '' ? t('returnUses.noReason') : `${r.code} - ${r.text ?? ''}`}
                                  </label>
                                  <small>
                                    {' '}({r.defaultCounts ? t('returnUses.defaultCounts') : t('returnUses.defaultNot')}
                                    {on !== r.defaultCounts ? <strong> · {t('returnUses.modified')}</strong> : null})
                                  </small>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>

      {data.log.length > 0 ? (
        <details style={{ marginTop: 12 }}>
          <summary>{t('returnUses.log')}</summary>
          <ul>
            {data.log.map((l, i) => (
              <li key={i}>
                <small>
                  {new Date(l.at).toLocaleString()} · {companyLabel(l.company as LogicalCompany)} ·{' '}
                  {t('returnUses.logRow', {
                    by: l.by ?? '?',
                    use: data.uses.find(u => u.use_id === l.use)?.[he ? 'label_he' : 'label_en'] ?? l.use,
                    code: l.code === '' ? t('returnUses.noReason') : l.code,
                    from: l.old === null ? '' : t(l.old ? 'returnUses.yes' : 'returnUses.no'),
                    to: t(l.new ? 'returnUses.yes' : 'returnUses.no'),
                  })}
                </small>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}
