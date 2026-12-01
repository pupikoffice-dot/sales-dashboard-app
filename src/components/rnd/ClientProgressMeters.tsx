import { useMemo } from 'react'
import { useLocale } from '../../context/LocaleContext'
import { computeMonthlyMeters, type MonthValue } from '../../lib/periodMeters'
import { Meter } from '../oversite/PeriodMeters'

/**
 * Client card: "where is this client against last year" for the year and the quarter, sales and (when allowed) gross
 * margin. Same bars as the Oversight header (goal = last year in full, line = where last year stood on the same date),
 * but built from the card's monthly totals, so inside the current month the line moves by the share of days passed.
 */
export function ClientProgressMeters({
  sales,
  margin,
  todayStr,
}: {
  sales: readonly MonthValue[]
  /** null when the user may not see item costs: then no margin meters */
  margin: readonly MonthValue[] | null
  todayStr: string
}) {
  const { t } = useLocale()
  const s = useMemo(() => computeMonthlyMeters(sales, todayStr), [sales, todayStr])
  const g = useMemo(() => (margin ? computeMonthlyMeters(margin, todayStr) : null), [margin, todayStr])

  const goalYear = t('pm.goalYear', { year: String(s.curYear - 1) })
  const goalQuarter = t('pm.goalQuarter', { q: String(s.quarterNo), year: String(s.curYear - 1) })

  return (
    <div className="pm-wrap">
      <section className="pm" aria-label={t('pm.aria')}>
        <Meter title={t('pm.year', { year: String(s.curYear) })} goalLbl={goalYear} doneYear={s.curYear} goalYear={s.curYear - 1} meter={s.year} />
        <Meter
          title={t('pm.quarter', { q: String(s.quarterNo), year: String(s.curYear) })}
          goalLbl={goalQuarter}
          doneYear={s.curYear}
          goalYear={s.curYear - 1}
          meter={s.quarter}
        />
        {g ? (
          <>
            <Meter title={t('pm.gmYear', { year: String(g.curYear) })} goalLbl={goalYear} doneYear={g.curYear} goalYear={g.curYear - 1} meter={g.year} />
            <Meter
              title={t('pm.gmQuarter', { q: String(g.quarterNo), year: String(g.curYear) })}
              goalLbl={goalQuarter}
              doneYear={g.curYear}
              goalYear={g.curYear - 1}
              meter={g.quarter}
            />
          </>
        ) : null}
      </section>
      <p className="pm-note">{t('pc.client.progressNote')}</p>
    </div>
  )
}
