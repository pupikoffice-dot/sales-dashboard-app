// The client card's "This month" box: month to date against last year and the client's usual pace, what is
// different, and what we might be missing. Rules in lib/clientMonth; nothing here is written by AI.
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useLocale } from '../../context/LocaleContext'
import { fetchClientMonth, stockToShow, summarizeClientMonth, type OverdueItem } from '../../lib/clientMonth'
import { fmtDate } from '../../lib/dates'
import { fmt0 } from '../../lib/format'

export function ClientThisMonth({ company, clientId, asUser, flagged, oldDebt }: {
  company: string
  clientId: string
  asUser?: string | null
  /** The client has an open flag: say so next to the suggestions. */
  flagged: boolean
  oldDebt: number
}) {
  const { t, monthNames } = useLocale()
  const q = useQuery({
    queryKey: ['client-month', company, clientId, asUser],
    queryFn: () => fetchClientMonth(company, clientId, asUser),
    staleTime: 5 * 60 * 1000,
  })
  const s = useMemo(() => (q.data ? summarizeClientMonth(q.data, company) : null), [q.data, company])
  if (q.isError) return <p className="status-msg hub-span-12">{t('pc.month.failed')}</p>
  if (!q.data || !s) return q.isLoading ? <p className="status-msg hub-span-12">{t('pc.month.loading')}</p> : null

  const month = monthNames[Number(q.data.today.slice(5, 7)) - 1]
  const year = Number(q.data.today.slice(0, 4))
  const signed = (v: number) => `${v > 0 ? '+' : ''}${fmt0(v)}`
  const tone = (v: number) => (v < 0 ? { color: 'var(--red)' } : v > 0 ? { color: 'var(--grn)' } : undefined)
  const stockCell = (i: OverdueItem) => {
    const v = stockToShow(company, i)
    if (v.kind === 'own') return <td>{fmt0(v.qty)}</td>
    if (v.kind === 'mt') return <td>{t('pc.month.mtStock', { n: fmt0(v.qty) })}</td>
    return <td>—</td>
  }
  const figures: Array<[string, number]> = [
    [t('pc.month.soFar'), s.cur],
    [t('pc.month.lastYear', { month, y: year - 1 }), s.ly],
    [t('pc.month.usualByNow'), s.usualByNow],
    [t('pc.month.usualMonth'), s.usualMonth],
  ]

  return (
    <section className="hub-card hub-span-12">
      <div className="hub-card-hdr">
        <h3>{t('pc.month.title', { month })}</h3>
        <span className="hub-card-aside">
          {q.data.dataThrough ? t('pc.month.aside', { date: fmtDate(q.data.dataThrough) }) : null}
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, marginBottom: 8 }}>
        {figures.map(([label, v]) => (
          <div key={label}>
            <div style={{ fontSize: '0.72rem', color: 'var(--muted2)' }}>{label}</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{fmt0(v)}</div>
          </div>
        ))}
      </div>
      {s.orderedCash || s.sentCash ? (
        <p style={{ margin: '0 0 8px', fontSize: '0.82rem' }}>{t('pc.month.pending', { ordered: fmt0(s.orderedCash), sent: fmt0(s.sentCash) })}</p>
      ) : null}
      {flagged || oldDebt > 0 ? (
        <p role="alert" style={{ margin: '0 0 8px', fontSize: '0.82rem', color: 'var(--red)' }}>
          ⚑ {t('pc.month.checkFirst')}
          {flagged ? ` ${t('pc.month.openFlag')}` : ''}
          {oldDebt > 0 ? ` ${t('pc.month.oldDebt', { amount: fmt0(oldDebt) })}` : ''}
        </p>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 16 }}>
        <div style={{ minWidth: 0, overflowX: 'auto' }}>
          <h4>{t('pc.month.different')}</h4>
          {s.brands.length ? (
            <table className="hub-table">
              <thead>
                <tr><th>{t('pc.month.brand')}</th><th>{t('pc.month.now')}</th><th>{t('pc.month.usualByNow')}</th><th>{t('pc.month.diff')}</th><th>{t('pc.month.ly')}</th></tr>
              </thead>
              <tbody>
                {s.brands.map(b => (
                  <tr key={b.brand}>
                    <td>{b.brand}</td><td>{fmt0(b.cur)}</td><td>{fmt0(b.usualByNow)}</td>
                    <td style={tone(b.diff)}>{signed(b.diff)}</td><td>{fmt0(b.ly)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="status-msg">{t('pc.month.noDiff')}</p>}
          {s.newItems.length ? (
            <>
              <h4>{t('pc.month.newItems')}</h4>
              <table className="hub-table">
                <tbody>
                  {s.newItems.map(i => (
                    <tr key={i.sku}><td dir="auto">{i.name} <small>{i.sku}</small></td><td>{fmt0(i.cur)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </div>

        <div style={{ minWidth: 0, overflowX: 'auto' }}>
          <h4>{t('pc.month.missing')}</h4>
          {s.overdue.length ? (
            <table className="hub-table">
              <thead>
                <tr><th>{t('pc.month.item')}</th><th>{t('pc.month.every')}</th><th>{t('pc.month.lastBought')}</th><th>{t('pc.month.perMonth')}</th><th>{t('pc.month.stock')}</th></tr>
              </thead>
              <tbody>
                {s.overdue.map(i => (
                  <tr key={i.sku}>
                    <td dir="auto">{i.name} <small>{i.sku}</small></td>
                    <td>{t('pc.month.days', { n: i.everyDays })}</td>
                    <td>{t('pc.client.daysAgo', { n: i.daysSince })}</td>
                    <td>{fmt0(i.usualMonth)}</td>
                    {stockCell(i)}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : s.outOfStock ? null : <p className="status-msg">{t('pc.month.noMissing')}</p>}
          {s.outOfStock ? <p className="status-msg">{t('pc.month.outOfStock', { n: s.outOfStock })}</p> : null}
          {s.waiting.length ? (
            <>
              <h4>{t('pc.month.waiting')}</h4>
              <table className="hub-table">
                <tbody>
                  {s.waiting.map(i => (
                    <tr key={i.sku}><td dir="auto">{i.name} <small>{i.sku}</small></td><td>{fmt0(i.orderedQty)}</td><td>{fmt0(i.orderedCash)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </div>
      </div>
    </section>
  )
}
