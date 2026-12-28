import { SortTh, useSortedRows } from '../../rnd/sortRows'
import { useLocale } from '../../../context/LocaleContext'
import { formatCcDate, isoToLocalDay } from '../../../lib/categoryControl'
import { addKeep, decideProposals, type RulesRow } from '../../../lib/categoryRules'
import { fmt0 } from '../../../lib/format'
import { downloadWorkbook, type WorkbookCell } from '../../../lib/spreadsheetExport'
import type { RunJob } from './CategoryRulesPanel'

export const fileDay = () => isoToLocalDay(new Date().toISOString())

const SOURCE_KEY = {
  low_stock: 'ccr.source.low_stock',
  history: 'ccr.source.history',
  answer: 'ccr.source.answer',
  no_stock: 'ccr.source.no_stock',
} as const

function useRows(rows: RulesRow[]) {
  return useSortedRows<RulesRow>(
    rows,
    {
      sku: r => r.sku,
      name: r => r.name,
      wms: r => r.wms,
      code: r => r.code,
      category: r => r.category,
      from: r => r.from,
      source: r => r.source,
      lastStock: r => r.lastStockAt,
    },
    null,
    ['sku', 'name', 'code', 'category', 'from', 'source'],
  )
}

export function UpdateLists(p: { company: string; rows: RulesRow[]; proposals: RulesRow[]; canWrite: boolean; busy: boolean; run: RunJob }) {
  const { t } = useLocale()
  const list = useRows(p.rows)
  const sugg = useRows(p.proposals)
  const source = (s: string | null) => (s && s in SOURCE_KEY ? t(SOURCE_KEY[s as keyof typeof SOURCE_KEY]) : '')

  const decide = (r: RulesRow, decision: 'approve' | 'reject') => {
    // a "no" has no undo and leaves the item on the low-stock category, on no list
    if (decision === 'reject' && !window.confirm(t('ccr.confirm.reject', { sku: r.sku }))) return
    p.run(async () => {
      const x = await decideProposals(p.company, [r.id], decision)
      return t('ccr.decided', { done: String(x.done), skipped: String(x.skipped) })
    })
  }

  const download = () => {
    const head: WorkbookCell[] = [t('ccr.col.item'), t('cc.col.name'), t('ccr.col.stock'), t('ccr.col.code'), t('ccr.col.category'), t('ccr.col.source')]
    downloadWorkbook(
      [{ name: t('ccr.tab.update'), rows: [head, ...p.rows.map(r => [r.sku, r.name, r.wms, r.code, r.category, source(r.source)])], widths: [20, 50, 10, 14, 24, 24], headerFilter: true }],
      `category_update_${p.company}_${fileDay()}.xlsx`,
    )
  }

  return (
    <div>
      {p.proposals.length > 0 && (
        <>
          <h3 style={{ margin: '12px 0 6px' }}>{t('ccr.proposals.title', { n: fmt0(p.proposals.length) })}</h3>
          <p style={{ margin: '4px 0' }}>{t('ccr.proposals.hint')}</p>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <SortTh label={t('ccr.col.item')} k="sku" left sort={sugg.sort} onSort={sugg.onSort} />
                  <SortTh label={t('cc.col.name')} k="name" left sort={sugg.sort} onSort={sugg.onSort} />
                  <SortTh label={t('ccr.col.stock')} k="wms" sort={sugg.sort} onSort={sugg.onSort} />
                  <SortTh label={t('ccr.col.current')} k="from" left sort={sugg.sort} onSort={sugg.onSort} />
                  <SortTh label={t('ccr.col.code')} k="code" left sort={sugg.sort} onSort={sugg.onSort} />
                  <SortTh label={t('ccr.col.category')} k="category" left sort={sugg.sort} onSort={sugg.onSort} />
                  {p.canWrite && <th>{t('cc.col.actions')}</th>}
                </tr>
              </thead>
              <tbody>
                {sugg.sorted.map(r => (
                  <tr key={r.id}>
                    <td>{r.sku}</td>
                    <td title={r.name}>{r.name}</td>
                    <td>{fmt0(r.wms)}</td>
                    <td>{r.from ?? ''}</td>
                    <td>{r.code ?? ''}</td>
                    <td>{r.category}</td>
                    {p.canWrite && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="dl-btn" disabled={p.busy} onClick={() => decide(r, 'approve')}>
                          {t('ccr.approve')}
                        </button>{' '}
                        <button type="button" className="dl-btn" disabled={p.busy} onClick={() => decide(r, 'reject')}>
                          {t('ccr.reject')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p style={{ margin: '12px 0 6px' }}>{t('ccr.update.hint')}</p>
      {!p.rows.length ? (
        <div className="err">{t('ccr.update.empty')}</div>
      ) : (
        <>
          <div className="dl-bar">
            <button type="button" className="dl-btn" onClick={download}>
              📥 {t('ccr.download')}
            </button>
          </div>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <SortTh label={t('ccr.col.item')} k="sku" left sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('cc.col.name')} k="name" left sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('ccr.col.stock')} k="wms" sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('ccr.col.code')} k="code" left sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('ccr.col.category')} k="category" left sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('ccr.col.source')} k="source" left sort={list.sort} onSort={list.onSort} />
                </tr>
              </thead>
              <tbody>
                {list.sorted.map(r => (
                  <tr key={r.id}>
                    <td>{r.sku}</td>
                    <td title={r.name}>{r.name}</td>
                    <td>{fmt0(r.wms)}</td>
                    <td>{r.code ?? ''}</td>
                    <td>{r.category}</td>
                    <td>{source(r.source)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

export function RemoveList(p: { company: string; rows: RulesRow[]; canWrite: boolean; canApprove: boolean; busy: boolean; run: RunJob }) {
  const { t } = useLocale()
  const list = useRows(p.rows)

  const keep = (r: RulesRow, kind: 'presale' | 'remove') => {
    if (!window.confirm(t(kind === 'presale' ? 'ccr.confirm.presale' : 'ccr.confirm.exempt', { sku: r.sku }))) return
    p.run(async () => ((await addKeep(p.company, kind, 'item', r.sku, null)) ? t('ccr.kept') : t('ccr.alreadyKept')))
  }

  const download = () => {
    const head: WorkbookCell[] = [t('ccr.col.item'), t('cc.col.name'), t('ccr.col.current'), t('cc.col.lastStock')]
    downloadWorkbook(
      [{ name: t('ccr.tab.remove'), rows: [head, ...p.rows.map(r => [r.sku, r.name, r.from, formatCcDate(r.lastStockAt)])], widths: [20, 50, 24, 16], headerFilter: true }],
      `category_remove_${p.company}_${fileDay()}.xlsx`,
    )
  }

  return (
    <div>
      <p style={{ margin: '6px 0' }}>{t('ccr.remove.hint')}</p>
      {!p.rows.length ? (
        <div className="err">{t('ccr.remove.empty')}</div>
      ) : (
        <>
          <div className="dl-bar">
            <button type="button" className="dl-btn" onClick={download}>
              📥 {t('ccr.download')}
            </button>
          </div>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <SortTh label={t('ccr.col.item')} k="sku" left sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('cc.col.name')} k="name" left sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('ccr.col.current')} k="from" left sort={list.sort} onSort={list.onSort} />
                  <SortTh label={t('cc.col.lastStock')} k="lastStock" sort={list.sort} onSort={list.onSort} />
                  {p.canWrite && <th>{t('cc.col.actions')}</th>}
                </tr>
              </thead>
              <tbody>
                {list.sorted.map(r => (
                  <tr key={r.id}>
                    <td>{r.sku}</td>
                    <td title={r.name}>{r.name}</td>
                    <td>{r.from ?? ''}</td>
                    <td data-sv={r.lastStockAt ?? ''}>{formatCcDate(r.lastStockAt) || '—'}</td>
                    {p.canWrite && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="dl-btn" disabled={p.busy} onClick={() => keep(r, 'presale')}>
                          {t('ccr.keepPresale')}
                        </button>
                        {p.canApprove && (
                          <>
                            {' '}
                            <button type="button" className="dl-btn" disabled={p.busy} onClick={() => keep(r, 'remove')}>
                              {t('ccr.keepExempt')}
                            </button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
