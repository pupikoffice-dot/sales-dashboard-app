import { useEffect } from 'react'
import { useLocale } from '../../context/LocaleContext'
import { fmtDatesInText } from '../../lib/dates'
import type { debtSpread } from '../../lib/debtMetrics'
import { fmt0 } from '../../lib/format'

/** Client card popup: the client's open debt by age. */
export function ClientDebtSpread({ name, spread, updated, onClose }: {
  name: string
  spread: ReturnType<typeof debtSpread>
  updated?: string
  onClose: () => void
}) {
  const { t } = useLocale()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const lines = [
    ...(spread.old !== 0 ? [{ label: t('oversite.debtOldDebt'), amount: spread.old }] : []),
    ...spread.months,
  ]

  return (
    <div className="debt-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="debt-modal" role="dialog" aria-modal="true" aria-label={t('pc.client.openDebt')} style={{ maxWidth: 420 }}>
        <div className="debt-modal-hdr">
          <span>
            {t('pc.client.openDebt')} · {name}
            {updated ? <><br />{t('oversite.lastUpdate')}: {fmtDatesInText(updated)}</> : null}
          </span>
          <button type="button" className="debt-modal-close" onClick={onClose} autoFocus>✕</button>
        </div>
        <div className="debt-modal-body">
          <div className="tw">
            <table>
              <tbody>
                {lines.map(l => (
                  <tr key={l.label}>
                    <td>{l.label}</td>
                    <td className="cr">{fmt0(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>{t('oversite.debtTotal')}</td>
                  <td className="cr" style={{ fontWeight: 700 }}>{fmt0(spread.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
