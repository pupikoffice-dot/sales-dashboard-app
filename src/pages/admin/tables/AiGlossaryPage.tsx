import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import { addGlossary, deleteGlossary, listGlossary, updateGlossary, type GlossaryEntry } from '../../../lib/aiGlossary'

/** Admin -> Tables -> AI glossary: the owner's business terms and rules, added to the AI assistant's instructions. */
export function AiGlossaryPage() {
  const { t } = useLocale()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['ai-glossary'], queryFn: listGlossary })
  const [term, setTerm] = useState('')
  const [meaning, setMeaning] = useState('')
  const [edit, setEdit] = useState<{ id: number; term: string; meaning: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const done = () => { setMsg(null); void qc.invalidateQueries({ queryKey: ['ai-glossary'] }) }
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : String(e))

  const add = useMutation({ mutationFn: () => addGlossary(term, meaning), onSuccess: () => { setTerm(''); setMeaning(''); done() }, onError: fail })
  const save = useMutation({ mutationFn: (e: { id: number; term: string; meaning: string }) => updateGlossary(e.id, { term: e.term.trim(), meaning: e.meaning.trim() }), onSuccess: () => { setEdit(null); done() }, onError: fail })
  const toggle = useMutation({ mutationFn: (e: GlossaryEntry) => updateGlossary(e.id, { enabled: !e.enabled }), onSuccess: done, onError: fail })
  const del = useMutation({ mutationFn: (id: number) => deleteGlossary(id), onSuccess: done, onError: fail })

  if (q.isLoading) return <p className="status-msg p-6">{t('common.loading')}</p>
  if (q.error) return <p className="status-msg error p-6">{q.error instanceof Error ? q.error.message : String(q.error)}</p>
  const rows = q.data ?? []
  const box: React.CSSProperties = { width: '100%', boxSizing: 'border-box' }

  return (
    <div className="p-6" style={{ maxWidth: 900 }}>
      <h1 style={{ marginTop: 0 }}>{t('aiGlossary.title')}</h1>
      <p style={{ color: '#6b7280' }}>{t('aiGlossary.intro')}</p>
      {msg && <p className="status-msg error">{msg}</p>}

      <div style={{ display: 'grid', gap: 6, marginBottom: 20 }}>
        <input style={box} value={term} onChange={e => setTerm(e.target.value)} placeholder={t('aiGlossary.termPlaceholder')} dir="auto" />
        <textarea style={box} rows={2} value={meaning} onChange={e => setMeaning(e.target.value)} placeholder={t('aiGlossary.meaningPlaceholder')} dir="auto" />
        <div><button type="button" disabled={!term.trim() || !meaning.trim() || add.isPending} onClick={() => add.mutate()}>{t('aiGlossary.add')}</button></div>
      </div>

      {rows.length === 0 ? <p>{t('aiGlossary.none')}</p> : (
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>
            <th style={{ textAlign: 'start', padding: '3px 8px' }}>{t('aiGlossary.col.term')}</th>
            <th style={{ textAlign: 'start', padding: '3px 8px' }}>{t('aiGlossary.col.meaning')}</th>
            <th style={{ padding: '3px 8px' }}>{t('aiGlossary.col.on')}</th>
            <th />
          </tr></thead>
          <tbody>
            {rows.map(r => edit?.id === r.id ? (
              <tr key={r.id} style={{ borderTop: '1px solid var(--border, #8882)' }}>
                <td style={{ padding: '3px 8px', verticalAlign: 'top' }}><input style={box} value={edit.term} onChange={e => setEdit({ ...edit, term: e.target.value })} dir="auto" /></td>
                <td style={{ padding: '3px 8px' }}><textarea style={box} rows={2} value={edit.meaning} onChange={e => setEdit({ ...edit, meaning: e.target.value })} dir="auto" /></td>
                <td />
                <td style={{ padding: '3px 8px', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                  <button type="button" disabled={!edit.term.trim() || !edit.meaning.trim()} onClick={() => save.mutate(edit)}>{t('common.save')}</button>{' '}
                  <button type="button" onClick={() => setEdit(null)}>{t('common.cancel')}</button>
                </td>
              </tr>
            ) : (
              <tr key={r.id} style={{ borderTop: '1px solid var(--border, #8882)', opacity: r.enabled ? 1 : 0.5 }}>
                <td style={{ padding: '3px 8px', verticalAlign: 'top', fontWeight: 600 }} dir="auto">{r.term}</td>
                <td style={{ padding: '3px 8px', whiteSpace: 'pre-wrap' }} dir="auto">{r.meaning}</td>
                <td style={{ padding: '3px 8px', textAlign: 'center', verticalAlign: 'top' }}><input type="checkbox" checked={r.enabled} onChange={() => toggle.mutate(r)} /></td>
                <td style={{ padding: '3px 8px', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                  <button type="button" onClick={() => setEdit({ id: r.id, term: r.term, meaning: r.meaning })}>{t('aiGlossary.edit')}</button>{' '}
                  <button type="button" onClick={() => { if (window.confirm(t('aiGlossary.confirmDelete'))) del.mutate(r.id) }}>{t('aiGlossary.delete')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p style={{ color: '#6b7280', fontSize: '0.85em', marginTop: 12 }}>{t('aiGlossary.footnote')}</p>
    </div>
  )
}
