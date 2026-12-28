import { useState } from 'react'
import { SortTh, useSortedRows } from '../../rnd/sortRows'
import { useLocale } from '../../../context/LocaleContext'
import { formatCcDate } from '../../../lib/categoryControl'
import { addKeep, removeKeep, type KeepKind, type KeepMatch, type KeepRow } from '../../../lib/categoryRules'
import type { RunJob } from './CategoryRulesPanel'

const KIND_KEY = {
  presale: 'ccr.keep.kind.presale',
  add: 'ccr.keep.kind.add',
  remove: 'ccr.keep.kind.remove',
  both: 'ccr.keep.kind.both',
} as const
const MATCH_KEY = { item: 'ccr.keep.match.item', prefix: 'ccr.keep.match.prefix' } as const

export function KeepSection(p: { company: string; rows: KeepRow[]; canWrite: boolean; canApprove: boolean; busy: boolean; run: RunJob }) {
  const { t } = useLocale()
  const kinds: KeepKind[] = p.canApprove ? ['remove', 'add', 'both', 'presale'] : ['presale']
  const [kindChoice, setKind] = useState<KeepKind>(kinds[0])
  const kind = kinds.includes(kindChoice) ? kindChoice : kinds[0]
  const [matchChoice, setMatch] = useState<KeepMatch>('item')
  const match: KeepMatch = kind === 'presale' ? 'item' : matchChoice
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const { sorted, sort, onSort } = useSortedRows<KeepRow>(
    p.rows,
    { kind: r => t(KIND_KEY[r.kind]), match: r => t(MATCH_KEY[r.match]), value: r => r.value, note: r => r.note, created: r => r.createdAt, by: r => r.by },
    null,
    ['kind', 'match', 'value', 'note', 'by'],
  )

  const add = () => {
    const v = value.trim()
    if (!v) return
    p.run(async () => {
      const done = await addKeep(p.company, kind, match, v, note.trim() || null)
      setValue('')
      setNote('')
      return done ? t('ccr.kept') : t('ccr.alreadyKept')
    })
  }

  const remove = (r: KeepRow) => {
    if (!window.confirm(t('ccr.confirm.delete', { value: r.value }))) return
    p.run(async () => ((await removeKeep(p.company, r.table, r.id)) ? t('cc.undone') : t('cc.undoNone')))
  }

  return (
    <div>
      <p style={{ margin: '6px 0' }}>{t('ccr.keep.hint')}</p>
      {p.canWrite && (
        <form
          style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end', margin: '8px 0' }}
          onSubmit={e => {
            e.preventDefault()
            add()
          }}
        >
          <label style={{ display: 'grid', gap: 2 }}>
            <span style={{ fontSize: 12, opacity: 0.75 }}>{t('ccr.keep.kind')}</span>
            <select className="sbar-search" value={kind} onChange={e => setKind(e.target.value as KeepKind)}>
              {kinds.map(k => (
                <option key={k} value={k}>
                  {t(KIND_KEY[k])}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 2 }}>
            <span style={{ fontSize: 12, opacity: 0.75 }}>{t('ccr.keep.match')}</span>
            <select className="sbar-search" value={match} disabled={kind === 'presale'} onChange={e => setMatch(e.target.value as KeepMatch)}>
              <option value="item">{t('ccr.keep.match.item')}</option>
              <option value="prefix">{t('ccr.keep.match.prefix')}</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: 2 }}>
            <span style={{ fontSize: 12, opacity: 0.75 }}>{t('ccr.keep.value')}</span>
            <input className="sbar-search" value={value} onChange={e => setValue(e.target.value)} required />
          </label>
          <label style={{ display: 'grid', gap: 2 }}>
            <span style={{ fontSize: 12, opacity: 0.75 }}>{t('cc.col.note')}</span>
            <input className="sbar-search" value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <button type="submit" className="dl-btn" disabled={p.busy || !value.trim()}>
            {t('ccr.keep.add')}
          </button>
        </form>
      )}

      {!p.rows.length ? (
        <div className="err">{t('ccr.keep.empty')}</div>
      ) : (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <SortTh label={t('ccr.keep.kind')} k="kind" left sort={sort} onSort={onSort} />
                <SortTh label={t('ccr.keep.match')} k="match" left sort={sort} onSort={onSort} />
                <SortTh label={t('ccr.keep.value')} k="value" left sort={sort} onSort={onSort} />
                <SortTh label={t('cc.col.note')} k="note" left sort={sort} onSort={onSort} />
                <SortTh label={t('cc.col.since')} k="created" sort={sort} onSort={onSort} />
                <SortTh label={t('cc.col.by')} k="by" left sort={sort} onSort={onSort} />
                {p.canWrite && <th>{t('cc.col.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {sorted.map(r => (
                <tr key={`${r.table}-${r.id}`}>
                  <td>{t(KIND_KEY[r.kind])}</td>
                  <td>{t(MATCH_KEY[r.match])}</td>
                  <td>{r.value}</td>
                  <td>{r.note ?? ''}</td>
                  <td data-sv={r.createdAt ?? ''}>{formatCcDate(r.createdAt) || '—'}</td>
                  <td>{r.by ?? ''}</td>
                  {p.canWrite && (
                    <td>
                      {(r.kind === 'presale' || p.canApprove) && (
                        <button type="button" className="dl-btn" disabled={p.busy} onClick={() => remove(r)}>
                          {t('ccr.keep.delete')}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
