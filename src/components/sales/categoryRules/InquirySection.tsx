import { useState } from 'react'
import { SortTh, useSortedRows } from '../../rnd/sortRows'
import { useLocale } from '../../../context/LocaleContext'
import {
  INQUIRY_SHEET,
  UPLOAD_MAX_ROWS,
  buildInquirySheets,
  parseInquiryUpload,
  uploadInquiry,
  type InquiryRow,
  type NumberRow,
  type UploadResult,
} from '../../../lib/categoryRules'
import { fmt0 } from '../../../lib/format'
import { downloadWorkbook, readWorkbookRows } from '../../../lib/spreadsheetExport'
import type { RunJob } from './CategoryRulesPanel'
import { fileDay } from './UpdateLists'

const REASON_KEY = {
  unknown_number: 'ccr.reason.unknown_number',
  not_in_stock: 'ccr.reason.not_in_stock',
  has_category: 'ccr.reason.has_category',
  exempt: 'ccr.reason.exempt',
  conflict: 'ccr.reason.conflict',
} as const

export function InquirySection(p: { company: string; rows: InquiryRow[]; numbers: NumberRow[]; canApprove: boolean; busy: boolean; run: RunJob }) {
  const { t } = useLocale()
  const [result, setResult] = useState<UploadResult | null>(null)
  const { sorted, sort, onSort } = useSortedRows<InquiryRow>(
    p.rows,
    { sku: r => r.sku, name: r => r.name, wms: r => r.wms, old: r => r.oldCategory },
    null,
    ['sku', 'name', 'old'],
  )
  const reason = (r: string) => (r in REASON_KEY ? t(REASON_KEY[r as keyof typeof REASON_KEY]) : r)

  const download = () => {
    const sheets = buildInquirySheets(p.rows, p.numbers)
    downloadWorkbook(
      sheets.map((s, i) => ({ name: s.sheet, rows: s.aoa, lists: s.lists, widths: i === 0 ? [20, 50, 10, 24, 36] : [18, 30, 36] })),
      `needs_category_${p.company}_${fileDay()}.xlsx`,
    )
  }

  const upload = (file: File) => {
    setResult(null)
    p.run(async () => {
      let aoa: unknown[][]
      try {
        aoa = await readWorkbookRows(file, INQUIRY_SHEET)
      } catch {
        return t('ccr.upload.readError')
      }
      const parsed = parseInquiryUpload(aoa)
      if (parsed.error) return t('ccr.upload.headers')
      if (!parsed.rows.length) return t('ccr.upload.empty')
      if (parsed.rows.length > UPLOAD_MAX_ROWS) return t('ccr.upload.tooMany', { n: fmt0(parsed.rows.length), max: fmt0(UPLOAD_MAX_ROWS) })
      const r = await uploadInquiry(p.company, parsed.rows)
      setResult(r)
      return t('ccr.upload.done', { accepted: fmt0(r.accepted), later: fmt0(r.savedForLater), rejected: fmt0(r.rejected.length) })
    })
  }

  return (
    <div>
      <p style={{ margin: '6px 0' }}>{t('ccr.needs.hint')}</p>
      <div className="dl-bar">
        {p.rows.length > 0 && (
          <button type="button" className="dl-btn" onClick={download}>
            📥 {t('ccr.download')}
          </button>
        )}
        {p.canApprove && (
          <label className="dl-btn" style={{ cursor: 'pointer' }}>
            📤 {t('ccr.upload')}
            <input
              type="file"
              accept=".xlsx,.xls"
              style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
              disabled={p.busy}
              onChange={e => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) upload(file)
              }}
            />
          </label>
        )}
      </div>

      {result && result.rejected.length > 0 && (
        <ul style={{ margin: '6px 0' }}>
          {result.rejected.map((r, i) => (
            <li key={`${r.sku}-${r.code}-${i}`}>
              <b>{r.sku}</b> ({r.code}): {reason(r.reason)}
            </li>
          ))}
        </ul>
      )}

      {!p.rows.length ? (
        <div className="err">{t('ccr.needs.empty')}</div>
      ) : (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <SortTh label={t('ccr.col.item')} k="sku" left sort={sort} onSort={onSort} />
                <SortTh label={t('cc.col.name')} k="name" left sort={sort} onSort={onSort} />
                <SortTh label={t('ccr.col.stock')} k="wms" sort={sort} onSort={onSort} />
                <SortTh label={t('ccr.col.oldCategory')} k="old" left sort={sort} onSort={onSort} />
              </tr>
            </thead>
            <tbody>
              {sorted.map(r => (
                <tr key={r.sku}>
                  <td>{r.sku}</td>
                  <td title={r.name}>{r.name}</td>
                  <td>{fmt0(r.wms)}</td>
                  <td>{r.oldCategory ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
