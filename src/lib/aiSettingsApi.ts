// AI settings (super admins only; row-level security enforces it in the database too).
import { supabase } from './supabase'
import type { ModelRole, ModelRow, ProviderRow } from '../../supabase/functions/_shared/ai/types.ts'

export type { ModelRole, ModelRow, ProviderRow }

export interface ProviderInfo extends ProviderRow { notes: string | null; sort_order: number }
export interface ModelInfo extends ModelRow { notes: string | null }
export interface AiLimits {
  questions_per_user_month: number
  analysis_per_user_month: number
  analysis_usd_per_user_month: number
  total_usd_month: number
}
export interface UsageRow {
  user_id: string | null; user_name: string | null; provider_id: string | null; model: string | null; role: string | null
  purpose: string; calls: number; tokens_in: number; tokens_out: number; cost_usd: number; errors: number
}
export interface TestResult { ok: boolean; text?: string; error?: string; tokens_in: number; tokens_out: number; cost_usd: number; ms: number }

export async function fetchProviders(): Promise<ProviderInfo[]> {
  const { data, error } = await supabase.from('ai_providers').select('*').order('sort_order')
  if (error) throw error
  return (data ?? []) as ProviderInfo[]
}

export async function fetchModels(): Promise<ModelInfo[]> {
  const { data, error } = await supabase.from('ai_models').select('*').order('role').order('fallback_order').order('id')
  if (error) throw error
  return (data ?? []).map(m => ({ ...m, price_in_per_m: m.price_in_per_m === null ? null : Number(m.price_in_per_m), price_out_per_m: m.price_out_per_m === null ? null : Number(m.price_out_per_m), price_per_minute: m.price_per_minute === null || m.price_per_minute === undefined ? null : Number(m.price_per_minute) })) as ModelInfo[]
}

export async function fetchLimits(): Promise<AiLimits> {
  const { data, error } = await supabase.from('ai_limits').select('questions_per_user_month, analysis_per_user_month, analysis_usd_per_user_month, total_usd_month').eq('id', true).single()
  if (error) throw error
  return { ...data, analysis_usd_per_user_month: Number(data.analysis_usd_per_user_month), total_usd_month: Number(data.total_usd_month) } as AiLimits
}

export async function fetchUsageMonth(): Promise<UsageRow[]> {
  const { data, error } = await supabase.rpc('ai_usage_month')
  if (error) throw error
  return ((data ?? []) as UsageRow[]).map(r => ({ ...r, cost_usd: Number(r.cost_usd), calls: Number(r.calls), tokens_in: Number(r.tokens_in), tokens_out: Number(r.tokens_out), errors: Number(r.errors) }))
}

async function stamp() {
  const { data } = await supabase.auth.getUser()
  return { updated_at: new Date().toISOString(), updated_by: data.user?.id ?? null }
}

export async function setProviderEnabled(id: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.from('ai_providers').update({ enabled, ...(await stamp()) }).eq('id', id)
  if (error) throw error
}

export type ModelPatch = Partial<Pick<ModelInfo, 'enabled' | 'model' | 'label' | 'price_in_per_m' | 'price_out_per_m' | 'price_per_minute' | 'max_tokens' | 'fallback_order' | 'options'>>

export async function updateModel(id: number, patch: ModelPatch): Promise<void> {
  const { error } = await supabase.from('ai_models').update({ ...patch, ...(await stamp()) }).eq('id', id)
  if (error) throw error
}

export async function addModel(m: { provider_id: string; model: string; label: string; role: ModelRole; price_in_per_m: number | null; price_out_per_m: number | null; price_per_minute?: number | null }): Promise<void> {
  const { error } = await supabase.from('ai_models').insert({ ...m, ...(await stamp()) })
  if (error) throw error
}

export async function deleteModel(id: number): Promise<void> {
  const { error } = await supabase.from('ai_models').delete().eq('id', id)
  if (error) throw error
}

export async function makeDefault(id: number): Promise<void> {
  const { error } = await supabase.rpc('ai_model_make_default', { p_model_id: id })
  if (error) throw error
}

export async function saveLimits(l: AiLimits): Promise<void> {
  const { error } = await supabase.from('ai_limits').update({ ...l, ...(await stamp()) }).eq('id', true)
  if (error) throw error
}

async function aiAdmin<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('ai-admin', { body })
  if (error) {
    // the function answers with {error} on 4xx/5xx: show that text, not the generic one
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { const j = await ctx.json(); if (j?.error) throw new Error(String(j.error)) } catch (e) { if (e instanceof Error && e.message) throw e }
    }
    throw error
  }
  return data as T
}

/** Which providers have their API key secret set (true/false only). */
export async function fetchKeyStatus(): Promise<Record<string, boolean>> {
  return (await aiAdmin<{ keys: Record<string, boolean> }>({ action: 'status' })).keys
}

export async function testModel(modelId: number): Promise<TestResult> {
  return aiAdmin<TestResult>({ action: 'test', model_id: modelId })
}

/** A short sentence spoken in that voice, as a playable data URL. Saves nothing. */
export async function voiceSampleUrl(modelId: number, voice: string, lang: 'he' | 'en'): Promise<string> {
  const r = await aiAdmin<{ audio: string; audio_mime: string }>({ action: 'voice_sample', model_id: modelId, voice, lang })
  return `data:${r.audio_mime};base64,${r.audio}`
}

// ---- Weekly price check (suggestions only; nothing changes until a super admin applies one) ----
export interface PriceSuggestion {
  id: number; kind: 'change' | 'cheaper' | 'unmatched'; model_id: number
  old_in: number | null; old_out: number | null; new_in: number | null; new_out: number | null
  alt_model: string | null; note: string | null; created_at: string
}
export interface PriceCheck { at: string; ok: boolean; models_seen: number | null; changes: number; cheaper: number; error: string | null }

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

export async function fetchPriceSuggestions(): Promise<PriceSuggestion[]> {
  const { data, error } = await supabase.from('ai_price_suggestions').select('*').eq('status', 'pending').order('kind').order('id')
  if (error) throw error
  return (data ?? []).map(r => ({ ...r, old_in: numOrNull(r.old_in), old_out: numOrNull(r.old_out), new_in: numOrNull(r.new_in), new_out: numOrNull(r.new_out) })) as PriceSuggestion[]
}

export async function fetchLastPriceCheck(): Promise<PriceCheck | null> {
  const { data, error } = await supabase.from('ai_price_checks').select('at, ok, models_seen, changes, cheaper, error').order('at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw error
  return (data as PriceCheck | null) ?? null
}

export async function runPriceCheck(): Promise<void> {
  const { data, error } = await supabase.functions.invoke('ai-price-check', { body: {} })
  if (error) {
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { const j = await ctx.json(); if (j?.error) throw new Error(String(j.error)) } catch (e) { if (e instanceof Error && e.message) throw e }
    }
    throw error
  }
  const err = (data as { error?: string } | null)?.error
  if (err) throw new Error(err)
}

export async function applyPriceSuggestion(id: number): Promise<void> {
  const { error } = await supabase.rpc('ai_apply_price_suggestion', { p_id: id })
  if (error) throw error
}

export async function dismissPriceSuggestion(id: number): Promise<void> {
  const { data } = await supabase.auth.getUser()
  const { error } = await supabase.from('ai_price_suggestions').update({ status: 'dismissed', decided_at: new Date().toISOString(), decided_by: data.user?.id ?? null }).eq('id', id)
  if (error) throw error
}
