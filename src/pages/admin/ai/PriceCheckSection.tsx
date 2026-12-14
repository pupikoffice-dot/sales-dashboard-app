import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import {
  applyPriceSuggestion, dismissPriceSuggestion, fetchLastPriceCheck, fetchPriceSuggestions, runPriceCheck,
  type ModelInfo, type PriceSuggestion,
} from '../../../lib/aiSettingsApi'

const RED = '#c62828'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const p = (n: number | null) => (n === null ? '–' : `$${n}`)

/** Weekly price check: suggestions from OpenRouter's public price list. Nothing changes until "Apply" is pressed. */
export function PriceCheckSection({ models, onApplied }: { models: ModelInfo[]; onApplied: () => void }) {
  const { t } = useLocale()
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const sugg = useQuery({ queryKey: ['ai-price-suggestions'], queryFn: fetchPriceSuggestions })
  const last = useQuery({ queryKey: ['ai-price-last'], queryFn: fetchLastPriceCheck })
  const reload = () => { void qc.invalidateQueries({ queryKey: ['ai-price-suggestions'] }); void qc.invalidateQueries({ queryKey: ['ai-price-last'] }) }
  const act = useMutation({
    mutationFn: (fn: () => Promise<void>) => fn(),
    onSuccess: () => { setError(null); reload() },
    onError: e => { setError(errText(e)); reload() },
  })
  const label = (id: number) => models.find(m => m.id === id)?.label ?? `#${id}`
  const rows = sugg.data ?? []
  const changes = rows.filter(r => r.kind === 'change')
  const cheaper = rows.filter(r => r.kind === 'cheaper')
  const unmatched = rows.filter(r => r.kind === 'unmatched')

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">{t('aiSettings.prices.title')}</h2>
        <button type="button" className="chip" disabled={act.isPending} onClick={() => act.mutate(runPriceCheck)}>
          {act.isPending ? t('aiSettings.prices.checking') : t('aiSettings.prices.checkNow')}
        </button>
      </div>
      <p className="text-xs text-gray-500" style={{ maxWidth: 860 }}>{t('aiSettings.prices.help')}</p>
      <p className="text-xs" style={{ color: last.data && !last.data.ok ? RED : undefined }}>
        {last.data
          ? last.data.ok
            ? t('aiSettings.prices.last', { when: new Date(last.data.at).toLocaleString(), n: String(last.data.models_seen ?? 0) })
            : t('aiSettings.prices.lastFailed', { when: new Date(last.data.at).toLocaleString(), message: last.data.error ?? '' })
          : t('aiSettings.prices.never')}
      </p>
      {error && <p className="status-msg error">{error}</p>}
      {sugg.error && <p className="status-msg error">{errText(sugg.error)}</p>}
      {last.data?.ok && rows.length === 0 && <p className="text-sm text-gray-500">{t('aiSettings.prices.none')}</p>}

      {changes.length > 0 && (
        <table className="w-full text-sm">
          <thead><tr className="text-gray-500">
            {(['model', 'now', 'suggested', ''] as const).map((c, i) => <th key={i} style={{ textAlign: 'start' }}>{c ? t(`aiSettings.prices.col.${c}` as 'aiSettings.prices.col.model') : ''}</th>)}
          </tr></thead>
          <tbody>{changes.map(r => (
            <tr key={r.id} className="border-t align-top">
              <td className="pr-3 py-1">{label(r.model_id)}<div className="text-xs text-gray-500" dir="ltr" style={{ textAlign: 'start' }}>{r.alt_model}</div></td>
              <td className="pr-3 py-1" dir="ltr" style={{ textAlign: 'start' }}>{p(r.old_in)} / {p(r.old_out)}</td>
              <td className="pr-3 py-1" dir="ltr" style={{ textAlign: 'start', fontWeight: 600 }}>{p(r.new_in)} / {p(r.new_out)}</td>
              <td className="py-1">
                <button type="button" className="chip active" disabled={act.isPending} onClick={() => act.mutate(async () => { await applyPriceSuggestion(r.id); onApplied() })}>{t('aiSettings.prices.apply')}</button>{' '}
                <button type="button" className="chip" disabled={act.isPending} onClick={() => act.mutate(() => dismissPriceSuggestion(r.id))}>{t('aiSettings.prices.dismiss')}</button>
              </td>
            </tr>))}
          </tbody>
        </table>
      )}

      {unmatched.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">{t('aiSettings.prices.unmatchedTitle')}</h3>
          <p className="text-xs text-gray-500" style={{ maxWidth: 860 }}>{t('aiSettings.prices.unmatchedHelp')}</p>
          <ul className="text-sm">{unmatched.map(r => (
            <li key={r.id}>{label(r.model_id)} <button type="button" className="chip" disabled={act.isPending} onClick={() => act.mutate(() => dismissPriceSuggestion(r.id))}>{t('aiSettings.prices.dismiss')}</button></li>
          ))}</ul>
        </div>
      )}

      {cheaper.length > 0 && <CheaperList rows={cheaper} label={label} busy={act.isPending} dismiss={id => act.mutate(() => dismissPriceSuggestion(id))} />}
    </section>
  )
}

function CheaperList({ rows, label, busy, dismiss }: { rows: PriceSuggestion[]; label: (id: number) => string; busy: boolean; dismiss: (id: number) => void }) {
  const { t } = useLocale()
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">{t('aiSettings.prices.cheaperTitle', { model: label(rows[0].model_id) })}</h3>
      <p className="text-xs text-gray-500" style={{ maxWidth: 860 }}>{t('aiSettings.prices.cheaperHelp')}</p>
      <ul className="text-sm space-y-1">
        {rows.map(r => (
          <li key={r.id}>
            <span dir="ltr" style={{ fontWeight: 600 }}>{r.alt_model}</span> · <span dir="ltr">{p(r.new_in)} / {p(r.new_out)}</span>{' '}
            <button type="button" className="chip" disabled={busy} onClick={() => dismiss(r.id)}>{t('aiSettings.prices.dismiss')}</button>
            <div className="text-xs text-gray-500">{r.note}</div>
          </li>
        ))}
      </ul>
    </div>
  )
}
