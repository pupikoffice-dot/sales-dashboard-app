import { useLocale } from '../../context/LocaleContext'
import type { pastCosts } from '../../lib/itemCostHistory'
import { fmt0, fmt2, fmtDateIso } from '../../lib/format'

/** Item card: what the item cost each time it was imported or bought locally. Shown only to users who may see costs. */
export function PastCosts({ rows }: { rows: ReturnType<typeof pastCosts> }) {
  const { t } = useLocale()
  return (
    <section className="hub-card hub-span-12">
      <div className="hub-card-hdr">
        <h3>{t('ic.past.title')}</h3>
        <span className="hub-card-aside">{t('ic.past.aside')}</span>
      </div>
      {rows.length ? (
        <div className="tw" style={{ maxHeight: 320, overflow: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>{t('pc.col.date')}</th>
                <th style={{ textAlign: 'left' }}>{t('pc.col.type')}</th>
                <th>{t('ic.tip.cost')}</th>
                <th>{t('ic.tip.qty')}</th>
                <th style={{ textAlign: 'left' }}>{t('pc.col.document')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.kind}|${r.date}|${r.doc}|${i}`}>
                  <td style={{ textAlign: 'left' }}>{fmtDateIso(r.date)}</td>
                  <td style={{ textAlign: 'left' }}>{t(r.kind === 'import' ? 'pc.move.import' : 'pc.move.local')}</td>
                  <td>{fmt2(r.cost)}</td>
                  <td>{fmt0(r.qty)}</td>
                  <td style={{ textAlign: 'left' }}>{r.doc ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="status-msg">{t('ic.past.none')}</p>
      )}
    </section>
  )
}
