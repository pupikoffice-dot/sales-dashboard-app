import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../../context/LocaleContext'
import {
  addModel, deleteModel, fetchKeyStatus, fetchLimits, fetchModels, fetchProviders, fetchUsageMonth, makeDefault,
  saveLimits, setProviderEnabled, testModel, updateModel, voiceSampleUrl,
  type AiLimits, type ModelInfo, type ModelPatch, type ModelRole, type ProviderInfo, type TestResult,
} from '../../../lib/aiSettingsApi'
import { SPEECH_VOICES } from '../../../../supabase/functions/_shared/ai/speech.ts'
import { PriceCheckSection } from './PriceCheckSection'
import type { MessageKey } from '../../../i18n/types'

const RED = '#c62828', GREEN = '#2e7d32', GREY = '#6b7280'
const ROLES: ModelRole[] = ['analysis', 'retrieval', 'router', 'voice', 'speech']
/** Voice input and spoken answers are priced per minute of audio and have no token settings or Test button. */
const isAudio = (r: ModelRole) => r === 'voice' || r === 'speech'
const usd = (n: number) => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Admin -> AI settings: which AI providers and models are switched on, what each model is used for, limits and this month's usage. */
export function AiSettingsPage() {
  const { t } = useLocale()
  const qc = useQueryClient()
  const providers = useQuery({ queryKey: ['ai-providers'], queryFn: fetchProviders })
  const models = useQuery({ queryKey: ['ai-models'], queryFn: fetchModels })
  const keys = useQuery({ queryKey: ['ai-keys'], queryFn: fetchKeyStatus, retry: false })
  const limits = useQuery({ queryKey: ['ai-limits'], queryFn: fetchLimits })
  const usage = useQuery({ queryKey: ['ai-usage-month'], queryFn: fetchUsageMonth })
  const [actionError, setActionError] = useState<string | null>(null)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['ai-providers'] })
    void qc.invalidateQueries({ queryKey: ['ai-models'] })
  }
  const run = useMutation({
    mutationFn: (fn: () => Promise<void>) => fn(),
    onSuccess: () => { setActionError(null); refresh() },
    onError: e => { setActionError(errText(e)); refresh() },
  })

  if (providers.isLoading || models.isLoading || limits.isLoading) return <p className="status-msg p-6">{t('common.loading')}</p>
  const loadErr = providers.error ?? models.error ?? limits.error
  if (loadErr) return <p className="status-msg error p-6">{t('aiSettings.error', { message: errText(loadErr) })}</p>

  const provs = providers.data ?? []
  const provById = new Map(provs.map(p => [p.id, p]))
  const keyOk = (id: string): boolean | null => (keys.data ? Boolean(keys.data[id]) : null)
  const runnable = (m: ModelInfo) => m.enabled && provById.get(m.provider_id)?.enabled && keyOk(m.provider_id) === true

  return (
    <div className="p-4 space-y-6" style={{ maxWidth: 1200 }}>
      <div>
        <h1 className="text-xl font-semibold">{t('aiSettings.title')}</h1>
        <p className="text-sm text-gray-500" style={{ maxWidth: 860 }}>{t('aiSettings.intro')}</p>
      </div>
      {actionError && <p className="status-msg error">{actionError}</p>}
      {keys.error && <p className="text-sm" style={{ color: RED }}>{t('aiSettings.keysError', { message: errText(keys.error) })}</p>}

      <section className="space-y-2">
        <h2 className="font-semibold">{t('aiSettings.providers')}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-gray-500">
              <th style={{ textAlign: 'start' }}>{t('aiSettings.col.on')}</th>
              <th style={{ textAlign: 'start' }}>{t('aiSettings.col.provider')}</th>
              <th style={{ textAlign: 'start' }}>{t('aiSettings.col.key')}</th>
              <th style={{ textAlign: 'start' }}>{t('aiSettings.col.dataLocation')}</th>
              <th style={{ textAlign: 'start' }}>{t('aiSettings.col.notes')}</th>
            </tr></thead>
            <tbody>
              {provs.map(p => <ProviderRowView key={p.id} p={p} keyOk={keyOk(p.id)} busy={run.isPending}
                onToggle={v => run.mutate(() => setProviderEnabled(p.id, v))} />)}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500" style={{ maxWidth: 860 }}>{t('aiSettings.keysHelp')}</p>
      </section>

      {ROLES.map(role => (
        <ModelSection key={role} role={role} models={(models.data ?? []).filter(m => m.role === role)} providers={provs}
          runnable={runnable} busy={run.isPending} run={fn => run.mutate(fn)} />
      ))}

      <PriceCheckSection models={models.data ?? []} onApplied={refresh} />

      <AddModel providers={provs} busy={run.isPending} onAdd={m => run.mutate(() => addModel(m))} />

      {limits.data && <LimitsForm initial={limits.data} onSaved={() => void qc.invalidateQueries({ queryKey: ['ai-limits'] })} />}

      <section className="space-y-2">
        <h2 className="font-semibold">{t('aiSettings.usage')}</h2>
        {usage.error ? <p className="status-msg error">{errText(usage.error)}</p>
          : (usage.data ?? []).length === 0 ? <p className="text-sm text-gray-500">{t('aiSettings.usageEmpty')}</p>
          : (
            <table className="w-full text-sm">
              <thead><tr className="text-gray-500">
                {(['user', 'model', 'purpose', 'calls', 'tokens', 'cost', 'errors'] as const).map(c =>
                  <th key={c} style={{ textAlign: 'start' }}>{t(`aiSettings.usageCol.${c}` as MessageKey)}</th>)}
              </tr></thead>
              <tbody>
                {usage.data!.map((u, i) => (
                  <tr key={i} className="border-t">
                    <td className="pr-3 py-1">{u.user_name ?? '-'}</td>
                    <td className="pr-3 py-1" dir="ltr" style={{ textAlign: 'start' }}>{u.provider_id} / {u.model}</td>
                    <td className="pr-3 py-1">{u.purpose}{u.role ? ` (${u.role})` : ''}</td>
                    <td className="pr-3 py-1">{u.calls}</td>
                    <td className="pr-3 py-1" dir="ltr" style={{ textAlign: 'start' }}>{u.tokens_in.toLocaleString()} / {u.tokens_out.toLocaleString()}</td>
                    <td className="pr-3 py-1" dir="ltr" style={{ textAlign: 'start' }}>{usd(u.cost_usd)}</td>
                    <td className="py-1" style={{ color: u.errors ? RED : undefined }}>{u.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>
    </div>
  )
}

function ProviderRowView({ p, keyOk, busy, onToggle }: { p: ProviderInfo; keyOk: boolean | null; busy: boolean; onToggle: (v: boolean) => void }) {
  const { t } = useLocale()
  return (
    <tr className="border-t align-top">
      <td className="pr-3 py-1"><input type="checkbox" checked={p.enabled} disabled={busy} onChange={e => onToggle(e.target.checked)} aria-label={p.label} /></td>
      <td className="pr-3 py-1">
        <div className="font-medium">{p.label}</div>
        <div className="text-xs text-gray-500" dir="ltr" style={{ textAlign: 'start' }}>{p.base_url}</div>
      </td>
      <td className="pr-3 py-1">
        <span style={{ color: keyOk === null ? GREY : keyOk ? GREEN : RED, fontWeight: 600 }}>
          {keyOk === null ? t('aiSettings.keyUnknown') : keyOk ? t('aiSettings.keySet') : t('aiSettings.keyMissing')}
        </span>
        <div className="text-xs text-gray-500" dir="ltr" style={{ textAlign: 'start' }}>{p.key_secret_name}</div>
      </td>
      <td className="pr-3 py-1" style={{ color: p.data_in_china ? RED : undefined, fontWeight: p.data_in_china ? 600 : 400 }}>
        {p.data_in_china ? t('aiSettings.china') : t('aiSettings.notChina')}
      </td>
      <td className="py-1 text-xs text-gray-500" style={{ maxWidth: 360 }}>{p.notes}</td>
    </tr>
  )
}

function ModelSection({ role, models, providers, runnable, busy, run }: {
  role: ModelRole; models: ModelInfo[]; providers: ProviderInfo[]; runnable: (m: ModelInfo) => boolean | undefined
  busy: boolean; run: (fn: () => Promise<void>) => void
}) {
  const { t } = useLocale()
  const provLabel = (id: string) => providers.find(p => p.id === id)?.label ?? id
  const active = models.filter(m => runnable(m))
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{t(`aiSettings.role.${role}` as MessageKey)}</h2>
      <p className="text-xs text-gray-500" style={{ maxWidth: 860 }}>{t(`aiSettings.roleHelp.${role}` as MessageKey)}</p>
      {active.length === 0 && <p className="text-sm" style={{ color: RED }}>{t('aiSettings.noneActive')}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-gray-500">
            {(isAudio(role) ? ['on', 'default', 'provider', 'model', 'pricePerMinute', 'order'] as const : ['on', 'default', 'provider', 'model', 'priceIn', 'priceOut', 'maxTokens', 'order', 'test'] as const).map(c =>
              <th key={c} style={{ textAlign: 'start' }}>{t(`aiSettings.col.${c}` as MessageKey)}</th>)}
            {role === 'speech' && <th style={{ textAlign: 'start' }}>{t('aiSettings.col.voice')}</th>}
            <th />
          </tr></thead>
          <tbody>
            {models.map(m => <ModelRowView key={m.id} m={m} provider={provLabel(m.provider_id)} runnable={!!runnable(m)} busy={busy} run={run} />)}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ModelRowView({ m, provider, runnable, busy, run }: { m: ModelInfo; provider: string; runnable: boolean; busy: boolean; run: (fn: () => Promise<void>) => void }) {
  const { t } = useLocale()
  const [test, setTest] = useState<TestResult | { ok: false; error: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const save = (patch: ModelPatch) => run(() => updateModel(m.id, patch))
  const num = (v: string) => (v.trim() === '' ? null : Number(v))
  async function doTest() {
    setTesting(true); setTest(null)
    try { setTest(await testModel(m.id)) } catch (e) { setTest({ ok: false, error: errText(e) }) } finally { setTesting(false) }
  }
  return (
    <tr className="border-t align-top" style={{ opacity: runnable ? 1 : 0.75 }}>
      <td className="pr-2 py-1"><input type="checkbox" checked={m.enabled} disabled={busy} onChange={e => save({ enabled: e.target.checked })} aria-label={m.label} /></td>
      <td className="pr-2 py-1"><input type="radio" checked={m.is_default} disabled={busy} onChange={() => run(() => makeDefault(m.id))} aria-label={t('aiSettings.col.default')} /></td>
      <td className="pr-2 py-1">{provider}</td>
      <td className="pr-2 py-1">
        <EditText value={m.model} onSave={v => save({ model: v })} disabled={busy} width={220} />
        {m.notes && <div className="text-xs" style={{ color: '#ed8c00', maxWidth: 260 }}>{m.notes}</div>}
      </td>
      {isAudio(m.role) ? (
        <td className="pr-2 py-1"><EditText value={m.price_per_minute?.toString() ?? ''} onSave={v => save({ price_per_minute: num(v) })} disabled={busy} width={70} /></td>
      ) : (<>
      <td className="pr-2 py-1"><EditText value={m.price_in_per_m?.toString() ?? ''} onSave={v => save({ price_in_per_m: num(v) })} disabled={busy} width={70} /></td>
      <td className="pr-2 py-1"><EditText value={m.price_out_per_m?.toString() ?? ''} onSave={v => save({ price_out_per_m: num(v) })} disabled={busy} width={70} /></td>
      <td className="pr-2 py-1"><EditText value={String(m.max_tokens)} onSave={v => save({ max_tokens: Number(v) || m.max_tokens })} disabled={busy} width={70} /></td>
      </>)}
      <td className="pr-2 py-1"><EditText value={String(m.fallback_order)} onSave={v => save({ fallback_order: Number(v) || 100 })} disabled={busy} width={50} /></td>
      {!isAudio(m.role) && <td className="pr-2 py-1" style={{ minWidth: 180 }}>
        <button type="button" className="chip" disabled={testing || !runnable} onClick={() => void doTest()}
          title={runnable ? undefined : t('aiSettings.testNeedsOn')}>
          {testing ? t('aiSettings.testing') : t('aiSettings.test')}
        </button>
        {test && (
          <div className="text-xs" style={{ color: test.ok ? GREEN : RED, maxWidth: 260 }}>
            {test.ok
              ? `${(test as TestResult).text} · ${(test as TestResult).ms} ms · ${usd((test as TestResult).cost_usd)}`
              : test.error}
          </div>
        )}
      </td>}
      {m.role === 'speech' && <td className="pr-2 py-1" style={{ minWidth: 220 }}><VoicePicker m={m} busy={busy} onSave={voice => save({ options: { ...m.options, voice } })} /></td>}
      <td className="py-1">
        <button type="button" className="text-xs" style={{ color: RED }} disabled={busy || m.is_default}
          onClick={() => { if (window.confirm(t('aiSettings.deleteConfirm', { model: m.model }))) run(() => deleteModel(m.id)) }}>
          {t('aiSettings.delete')}
        </button>
      </td>
    </tr>
  )
}

/** Choose the spoken voice: listen to any voice first, then save. Saving applies to everyone. */
function VoicePicker({ m, busy, onSave }: { m: ModelInfo; busy: boolean; onSave: (voice: string) => void }) {
  const { t } = useLocale()
  const saved = String((m.options as { voice?: string } | null)?.voice || 'coral')
  const [voice, setVoice] = useState(saved)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setVoice(saved), [saved])
  const voices: string[] = [...SPEECH_VOICES]
  if (!voices.includes(saved)) voices.push(saved)

  async function listen(lang: 'he' | 'en') {
    setPlaying(true); setError(null)
    // created inside the click so phone browsers allow it to play after the wait
    const audio = new Audio()
    try {
      audio.src = await voiceSampleUrl(m.id, voice, lang)
      await audio.play()
    } catch (e) { setError(errText(e)) }
    finally { setPlaying(false) }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        <select className="sbar-search" dir="ltr" value={voice} disabled={busy} onChange={e => setVoice(e.target.value)} aria-label={t('aiSettings.col.voice')}>
          {voices.map(v => <option key={v} value={v}>{v}</option>)}
        </select>
        {(['he', 'en'] as const).map(l => (
          <button key={l} type="button" className="chip" disabled={playing} onClick={() => void listen(l)}>
            {t(l === 'he' ? 'aiSettings.voice.listenHe' : 'aiSettings.voice.listenEn')}
          </button>
        ))}
        {voice !== saved && <button type="button" className="chip active" disabled={busy} onClick={() => onSave(voice)}>{t('aiSettings.save')}</button>}
      </div>
      {error && <div className="text-xs" style={{ color: RED, maxWidth: 260 }}>{error}</div>}
    </div>
  )
}

/** A text box that saves when it loses focus or Enter is pressed, and only when the value changed. */
function EditText({ value, onSave, disabled, width }: { value: string; onSave: (v: string) => void; disabled: boolean; width: number }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = () => { if (v.trim() !== value) onSave(v.trim()) }
  return (
    <input className="sbar-search" dir="ltr" style={{ width }} value={v} disabled={disabled}
      onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} />
  )
}

function AddModel({ providers, busy, onAdd }: { providers: ProviderInfo[]; busy: boolean; onAdd: (m: Parameters<typeof addModel>[0]) => void }) {
  const { t } = useLocale()
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '')
  const [model, setModel] = useState('')
  const [role, setRole] = useState<ModelRole>('retrieval')
  const [pin, setPin] = useState('')
  const [pout, setPout] = useState('')
  const valid = providerId && model.trim()
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{t('aiSettings.addTitle')}</h2>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col">{t('aiSettings.col.provider')}
          <select className="sbar-search" value={providerId} onChange={e => setProviderId(e.target.value)}>
            {providers.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col">{t('aiSettings.col.model')}
          <input className="sbar-search" dir="ltr" value={model} onChange={e => setModel(e.target.value)} style={{ width: 240 }} />
        </label>
        <label className="flex flex-col">{t('aiSettings.col.role')}
          <select className="sbar-search" value={role} onChange={e => setRole(e.target.value as ModelRole)}>
            {ROLES.map(r => <option key={r} value={r}>{t(`aiSettings.role.${r}` as MessageKey)}</option>)}
          </select>
        </label>
        <label className="flex flex-col">{t(isAudio(role) ? 'aiSettings.col.pricePerMinute' : 'aiSettings.col.priceIn')}
          <input className="sbar-search" dir="ltr" value={pin} onChange={e => setPin(e.target.value)} style={{ width: 80 }} />
        </label>
        {!isAudio(role) && <label className="flex flex-col">{t('aiSettings.col.priceOut')}
          <input className="sbar-search" dir="ltr" value={pout} onChange={e => setPout(e.target.value)} style={{ width: 80 }} />
        </label>}
        <button type="button" className="chip active" disabled={!valid || busy} onClick={() => {
          onAdd({ provider_id: providerId, model: model.trim(), label: model.trim(), role,
            price_in_per_m: isAudio(role) || pin.trim() === '' ? null : Number(pin), price_out_per_m: isAudio(role) || pout.trim() === '' ? null : Number(pout),
            price_per_minute: isAudio(role) && pin.trim() !== '' ? Number(pin) : null })
          setModel(''); setPin(''); setPout('')
        }}>{t('aiSettings.add')}</button>
      </div>
    </section>
  )
}

function LimitsForm({ initial, onSaved }: { initial: AiLimits; onSaved: () => void }) {
  const { t } = useLocale()
  const [l, setL] = useState(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const fields: (keyof AiLimits)[] = ['questions_per_user_month', 'analysis_per_user_month', 'analysis_usd_per_user_month', 'total_usd_month']
  const changed = fields.some(f => l[f] !== initial[f])
  async function save() {
    setSaving(true)
    try { await saveLimits(l); setMsg({ ok: true, text: t('aiSettings.saved') }); onSaved() }
    catch (e) { setMsg({ ok: false, text: errText(e) }) }
    finally { setSaving(false) }
  }
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{t('aiSettings.limits')}</h2>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        {fields.map(f => (
          <label key={f} className="flex flex-col">{t(`aiSettings.limit.${f}` as MessageKey)}
            <input className="sbar-search" type="number" min={0} dir="ltr" style={{ width: 120 }} value={l[f]}
              onChange={e => setL({ ...l, [f]: Number(e.target.value) })} />
          </label>
        ))}
        <button type="button" className="chip active" disabled={!changed || saving} onClick={() => void save()}>{t('aiSettings.save')}</button>
        {msg && <span style={{ color: msg.ok ? GREEN : RED }}>{msg.text}</span>}
      </div>
      <p className="text-xs text-gray-500" style={{ maxWidth: 860 }}>{t('aiSettings.limitsHelp')}</p>
    </section>
  )
}
