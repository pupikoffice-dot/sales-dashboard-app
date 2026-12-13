import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { AI_COMPANY_NAMES } from '../../../lib/aiChatApi'
import { deleteExample, listExamples, updateExample, type AiExampleRow, type ExampleStatus } from '../../../lib/aiExamples'

/** Admin -> Tables -> AI examples: approve the questions people thumbed up before the AI may reuse them as examples. */
export function AiExamplesPage() {
  const { t } = useLocale()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['ai-examples'], queryFn: listExamples })
  const [tab, setTab] = useState<ExampleStatus>('pending')
  const [edit, setEdit] = useState<{ id: number; question: string; note: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const done = () => { setMsg(null); void qc.invalidateQueries({ queryKey: ['ai-examples'] }) }
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : String(e))

  const setStatus = useMutation({ mutationFn: (v: { id: number; status: ExampleStatus }) => updateExample(v.id, { status: v.status }), onSuccess: done, onError: fail })
  const save = useMutation({ mutationFn: (e: { id: number; question: string; note: string }) => updateExample(e.id, { question: e.question.trim(), note: e.note.trim() }), onSuccess: () => { setEdit(null); done() }, onError: fail })
  const del = useMutation({ mutationFn: (id: number) => deleteExample(id), onSuccess: done, onError: fail })

  if (q.isLoading) return <p className="status-msg p-6">{t('common.loading')}</p>
  if (q.error) return <p className="status-msg error p-6">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
  const all = q.data ?? []
  const count = (s: ExampleStatus) => all.filter(r => r.status === s).length
  const rows: AiExampleRow[] = all.filter(r => r.status === tab)
  const box: React.CSSProperties = { width: '100%', boxSizing: 'border-box' }
  const cell: React.CSSProperties = { padding: '3px 8px', verticalAlign: 'top' }

  return (
    <div className="p-6" style={{ maxWidth: 960 }}>
      <h1 style={{ marginTop: 0 }}>{t('aiExamples.title')}</h1>
      <p style={{ color: '#6b7280' }}>{t('aiExamples.intro')}</p>
      {msg && <p className="status-msg error">{msg}</p>}

      <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
        {(['pending', 'approved', 'rejected'] as const).map(s => (
          <button key={s} type="button" aria-pressed={tab === s} onClick={() => { setTab(s); setEdit(null) }} style={{ fontWeight: tab === s ? 700 : 400 }}>
            {t(`aiExamples.tab.${s}`)} ({count(s)})
          </button>
        ))}
      </div>

      {rows.length === 0 ? <p>{t('aiExamples.none')}</p> : (
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            <th style={{ ...cell, textAlign: 'start' }}>{t('aiExamples.col.question')}</th>
            <th style={{ ...cell, textAlign: 'start' }}>{t('aiExamples.col.note')}</th>
            <th style={{ ...cell, textAlign: 'start' }}>{t('aiExamples.col.tools')}</th>
            <th />
          </tr></thead>
          <tbody>
            {rows.map(r => edit?.id === r.id ? (
              <tr key={r.id} style={{ borderTop: '1px solid var(--border, #8882)' }}>
                <td style={cell}><textarea style={box} rows={2} value={edit.question} onChange={e => setEdit({ ...edit, question: e.target.value })} dir="auto" /></td>
                <td style={cell}><textarea style={box} rows={2} value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} placeholder={t('aiExamples.notePlaceholder')} dir="auto" /></td>
                <td style={cell} />
                <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                  <button type="button" disabled={!edit.question.trim()} onClick={() => save.mutate(edit)}>{t('common.save')}</button>{' '}
                  <button type="button" onClick={() => setEdit(null)}>{t('common.cancel')}</button>
                </td>
              </tr>
            ) : (
              <tr key={r.id} style={{ borderTop: '1px solid var(--border, #8882)' }}>
                <td style={{ ...cell, fontWeight: 600, whiteSpace: 'pre-wrap' }} dir="auto">{r.question}</td>
                <td style={{ ...cell, whiteSpace: 'pre-wrap' }} dir="auto">{r.note}</td>
                <td style={cell}>
                  {[...new Set(r.tools)].join(', ')}
                  {r.companies.length > 0 && <div style={{ color: '#6b7280', fontSize: '0.85em' }}>{r.companies.map(c => AI_COMPANY_NAMES[c] ?? c).join(' + ')}</div>}
                </td>
                <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                  {r.status !== 'approved' && <><button type="button" onClick={() => setStatus.mutate({ id: r.id, status: 'approved' })}>{t('aiExamples.approve')}</button>{' '}</>}
                  {r.status !== 'rejected' && <><button type="button" onClick={() => setStatus.mutate({ id: r.id, status: 'rejected' })}>{t('aiExamples.reject')}</button>{' '}</>}
                  <button type="button" onClick={() => setEdit({ id: r.id, question: r.question, note: r.note })}>{t('aiGlossary.edit')}</button>{' '}
                  <button type="button" onClick={() => { if (window.confirm(t('aiExamples.confirmDelete'))) del.mutate(r.id) }}>{t('aiGlossary.delete')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p style={{ color: '#6b7280', fontSize: '0.85em', marginTop: 12 }}>{t('aiExamples.footnote')}</p>
    </div>
  )
}
