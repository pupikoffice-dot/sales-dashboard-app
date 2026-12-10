import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { useDashboardAccess } from '../../../context/DashboardAccessContext'
import { useAuth } from '../../../context/AuthContext'
import { companyLabel } from '../../../lib/salesMetrics'
import {
  addFlag, deleteFlag, listFlagReasons, listFlags, resolveFlag, saveFlagReason, searchClientsToFlag, updateFlag,
  type ClientHitForFlag, type FlagRow, type FlagStatus,
} from '../../../lib/clientFlags'
import type { LogicalCompany } from '../../../types/dashboard'

const ALL_COMPANIES: LogicalCompany[] = ['pupik', 'mt', 'grow', 'gold']
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Jerusalem' })

/** Admin - tables > Flagged clients: flag a client with a reason (shown on its client card), manage the reasons. */
export function FlaggedClientsPage() {
  const { t, dir } = useLocale()
  const qc = useQueryClient()
  const { access } = useDashboardAccess()
  const { isSuperAdmin } = useAuth()
  const companies = ALL_COMPANIES.filter(c => isSuperAdmin || access?.companies.includes(c))

  const [status, setStatus] = useState<FlagStatus>('open')
  const [msg, setMsg] = useState<string | null>(null)
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : String(e))

  const reasons = useQuery({ queryKey: ['flag-reasons'], queryFn: listFlagReasons })
  const flags = useQuery({ queryKey: ['client-flags', status], queryFn: () => listFlags(null, status) })
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['client-flags'] })
    await qc.invalidateQueries({ queryKey: ['client-card-flags'] }) // an open client card re-reads its flags
  }

  // --- add a flag ---
  const [company, setCompany] = useState<LogicalCompany>(companies[0] ?? 'pupik')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<ClientHitForFlag[] | null>(null)
  const [picked, setPicked] = useState<ClientHitForFlag | null>(null)
  const [reasonId, setReasonId] = useState<number | ''>('')
  const [note, setNote] = useState('')
  const [checkName, setCheckName] = useState('')
  const [statusText, setStatusText] = useState('')
  const activeReasons = (reasons.data ?? []).filter(r => r.active)

  async function search() {
    setMsg(null); setPicked(null)
    try { setHits(await searchClientsToFlag(company, query)) } catch (e) { fail(e) }
  }
  const add = useMutation({
    mutationFn: () => addFlag(company, picked!.clientId, picked!.name, Number(reasonId), note, checkName, statusText),
    onSuccess: async () => { setPicked(null); setHits(null); setQuery(''); setNote(''); setCheckName(''); setStatusText(''); setReasonId(''); setMsg(t('flags.added')); await refresh() },
    onError: fail,
  })
  const resolve = useMutation({ mutationFn: (v: { id: number; resolved: boolean }) => resolveFlag(v.id, v.resolved), onSuccess: refresh, onError: fail })
  // --- edit a flag (reason, note, name on check) ---
  const [editFlag, setEditFlag] = useState<{ id: number; reasonId: number; note: string; checkName: string; statusText: string } | null>(null)
  const startEdit = (f: FlagRow) => setEditFlag({ id: f.id, reasonId: f.reasonId, note: f.note ?? '', checkName: f.checkName ?? '', statusText: f.statusText ?? '' })
  const saveEdit = useMutation({
    mutationFn: (v: { id: number; reasonId: number; note: string; checkName: string; statusText: string }) => updateFlag(v.id, v.reasonId, v.note, v.checkName, v.statusText),
    onSuccess: async () => { setEditFlag(null); setMsg(null); await refresh() },
    onError: fail,
  })
  const remove = useMutation({ mutationFn: (id: number) => deleteFlag(id), onSuccess: refresh, onError: fail })

  // --- reasons ---
  const [newReason, setNewReason] = useState('')
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null)
  const saveReason = useMutation({
    mutationFn: (v: { id: number | null; name: string; active: boolean }) => saveFlagReason(v.id, v.name, v.active),
    onSuccess: async () => { setNewReason(''); setEditing(null); setMsg(null); await qc.invalidateQueries({ queryKey: ['flag-reasons'] }) },
    onError: fail,
  })

  return (
    <div className="panel" style={{ padding: 16 }} dir={dir}>
      <h2 style={{ marginTop: 0 }}>{t('nav.adminFlaggedClients')}</h2>
      <p className="sel-months-list" style={{ marginTop: 0 }}>{t('flags.intro')}</p>
      {msg ? <p className="status-msg" role="status">{msg}</p> : null}

      <section style={{ marginBottom: 20 }}>
        <h3>{t('flags.addTitle')}</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={company} onChange={e => { setCompany(e.target.value as LogicalCompany); setHits(null); setPicked(null) }} aria-label={t('flags.company')}>
            {companies.map(c => <option key={c} value={c}>{companyLabel(c)}</option>)}
          </select>
          <input className="sbar-search" style={{ minWidth: 240 }} value={query} placeholder={t('flags.searchPlaceholder')}
            onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void search() }} />
          <button type="button" className="chip" onClick={() => void search()} disabled={query.trim().length < 2}>{t('flags.search')}</button>
        </div>
        {hits && !picked ? (
          hits.length ? (
            <div className="tw" style={{ marginTop: 8, maxHeight: 220, overflow: 'auto' }}>
              <table>
                <tbody>
                  {hits.map(h => (
                    <tr key={h.clientId}>
                      <td>{h.clientId}</td>
                      <td style={{ textAlign: 'start' }}>{h.name ?? '—'}</td>
                      <td><button type="button" className="chip" onClick={() => setPicked(h)}>{t('flags.choose')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="status-msg">{t('flags.noClients')}</p>
        ) : null}
        {picked ? (
          <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <b>{picked.clientId} · {picked.name ?? ''}</b>
            <select value={reasonId} onChange={e => setReasonId(e.target.value ? Number(e.target.value) : '')} aria-label={t('flags.reason')}>
              <option value="">{t('flags.chooseReason')}</option>
              {activeReasons.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <input className="sbar-search" style={{ minWidth: 200 }} value={checkName} placeholder={t('flags.checkNamePlaceholder')} onChange={e => setCheckName(e.target.value)} />
            <input className="sbar-search" style={{ minWidth: 260 }} value={statusText} placeholder={t('flags.statusTextPlaceholder')} onChange={e => setStatusText(e.target.value)} />
            <input className="sbar-search" style={{ minWidth: 260 }} value={note} placeholder={t('flags.notePlaceholder')} onChange={e => setNote(e.target.value)} />
            <button type="button" className="chip active" disabled={reasonId === '' || add.isPending} onClick={() => add.mutate()}>{t('flags.flag')}</button>
            <button type="button" className="chip" onClick={() => setPicked(null)}>{t('flags.cancel')}</button>
          </div>
        ) : null}
      </section>

      <section style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>{t('flags.tableTitle')}</h3>
          {(['open', 'resolved', 'all'] as FlagStatus[]).map(s => (
            <button key={s} type="button" className={`chip${status === s ? ' active' : ''}`} onClick={() => setStatus(s)}>{t(`flags.status.${s}` as const)}</button>
          ))}
        </div>
        {flags.isLoading ? <p className="status-msg">…</p> : null}
        {flags.error ? <p className="status-msg error">{(flags.error as Error).message}</p> : null}
        {flags.data && !flags.data.length ? <p className="status-msg">{t('flags.none')}</p> : null}
        {flags.data?.length ? (
          <div className="tw" style={{ marginTop: 8 }}>
            <table>
              <thead>
                <tr>
                  <th>{t('flags.company')}</th><th>{t('flags.clientNo')}</th><th>{t('flags.clientName')}</th><th>{t('flags.checkName')}</th><th>{t('flags.reason')}</th>
                  <th>{t('flags.statusText')}</th><th>{t('flags.note')}</th><th>{t('flags.setBy')}</th><th>{t('flags.date')}</th><th />
                </tr>
              </thead>
              <tbody>
                {flags.data.map(f => {
                  const ed = editFlag?.id === f.id ? editFlag : null
                  return (
                    <tr key={f.id} style={f.resolvedAt ? { opacity: 0.6 } : undefined}>
                      <td>{companyLabel(f.company as LogicalCompany)}</td>
                      <td>{f.clientId}</td>
                      <td style={{ textAlign: 'start' }}>{f.clientName ?? '—'}</td>
                      <td style={{ textAlign: 'start' }}>
                        {ed ? <input className="sbar-search" value={ed.checkName} placeholder={t('flags.checkNamePlaceholder')} onChange={e => setEditFlag({ ...ed, checkName: e.target.value })} /> : (f.checkName ?? '')}
                      </td>
                      <td>
                        {ed ? (
                          <select value={ed.reasonId} onChange={e => setEditFlag({ ...ed, reasonId: Number(e.target.value) })} aria-label={t('flags.reason')}>
                            {(reasons.data ?? []).filter(r => r.active || r.id === f.reasonId).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </select>
                        ) : f.reason}
                      </td>
                      <td style={{ textAlign: 'start' }}>
                        {ed ? <input className="sbar-search" value={ed.statusText} placeholder={t('flags.statusTextPlaceholder')} onChange={e => setEditFlag({ ...ed, statusText: e.target.value })} /> : (f.statusText ?? '')}
                      </td>
                      <td style={{ textAlign: 'start' }}>
                        {ed ? <input className="sbar-search" value={ed.note} placeholder={t('flags.notePlaceholder')} onChange={e => setEditFlag({ ...ed, note: e.target.value })} /> : (f.note ?? '')}
                      </td>
                      <td>{f.createdBy}</td>
                      <td>{fmtDate(f.createdAt)}{f.resolvedAt ? ` → ${fmtDate(f.resolvedAt)}` : ''}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {ed ? (
                          <>
                            <button type="button" className="chip active" disabled={saveEdit.isPending} onClick={() => saveEdit.mutate(ed)}>{t('flags.save')}</button>{' '}
                            <button type="button" className="chip" onClick={() => setEditFlag(null)}>{t('flags.cancel')}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="chip" onClick={() => startEdit(f)}>{t('flags.edit')}</button>{' '}
                            <button type="button" className="chip" onClick={() => resolve.mutate({ id: f.id, resolved: !f.resolvedAt })}>
                              {f.resolvedAt ? t('flags.reopen') : t('flags.resolve')}
                            </button>{' '}
                            <button type="button" className="chip" onClick={() => { if (window.confirm(t('flags.confirmDelete'))) remove.mutate(f.id) }}>{t('flags.delete')}</button>
                          </>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section>
        <h3>{t('flags.reasonsTitle')}</h3>
        <p className="sel-months-list" style={{ marginTop: 0 }}>{t('flags.reasonsIntro')}</p>
        <div className="tw">
          <table>
            <thead><tr><th>{t('flags.reason')}</th><th>{t('flags.uses')}</th><th>{t('flags.active')}</th><th /></tr></thead>
            <tbody>
              {(reasons.data ?? []).map(r => (
                <tr key={r.id} style={r.active ? undefined : { opacity: 0.6 }}>
                  <td style={{ textAlign: 'start' }}>
                    {editing?.id === r.id
                      ? <input className="sbar-search" value={editing.name} onChange={e => setEditing({ id: r.id, name: e.target.value })} />
                      : r.name}
                  </td>
                  <td>{r.uses}</td>
                  <td>
                    <input type="checkbox" checked={r.active} aria-label={t('flags.active')}
                      onChange={e => saveReason.mutate({ id: r.id, name: r.name, active: e.target.checked })} />
                  </td>
                  <td>
                    {editing?.id === r.id ? (
                      <>
                        <button type="button" className="chip active" onClick={() => saveReason.mutate({ id: r.id, name: editing.name, active: r.active })}>{t('flags.save')}</button>{' '}
                        <button type="button" className="chip" onClick={() => setEditing(null)}>{t('flags.cancel')}</button>
                      </>
                    ) : <button type="button" className="chip" onClick={() => setEditing({ id: r.id, name: r.name })}>{t('flags.rename')}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input className="sbar-search" value={newReason} placeholder={t('flags.newReasonPlaceholder')} onChange={e => setNewReason(e.target.value)} />
          <button type="button" className="chip active" disabled={!newReason.trim()} onClick={() => saveReason.mutate({ id: null, name: newReason, active: true })}>{t('flags.addReason')}</button>
        </div>
      </section>
    </div>
  )
}
