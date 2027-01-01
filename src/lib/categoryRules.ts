import { supabase } from './supabase'
import { formatCcDate, type CategoryControlData } from './categoryControl'
import type { DropdownList } from './xlsxDropdown'

/**
 * Category rules (monkeytime): update, inquiry and remove lists for companies that have a rules row.
 * RPCs: get_category_rules, category_rules_decide, _add_keep, _remove_keep, _upload
 * (migration 20261231130000_category_rules_rpcs.sql). Nothing here writes to the ERP.
 */

export interface RulesRow {
  id: number
  co: string
  sku: string
  name: string
  wms: number
  /** Category number to type into the ERP; null on a removal. */
  code: string | null
  /** Category to enter ('' = remove). */
  category: string
  /** Category the item has now (suggestions and removals). */
  from: string | null
  source: string | null
  createdAt: string | null
  lastStockAt: string | null
}

export interface InquiryRow {
  co: string
  sku: string
  name: string
  wms: number
  oldCategory: string | null
}

export interface NumberRow {
  co: string
  code: string
  name: string
}

export type KeepKind = 'add' | 'remove' | 'both' | 'presale'
export type KeepMatch = 'item' | 'prefix'

export interface KeepRow {
  id: number
  co: string
  table: 'exemption' | 'mark'
  kind: KeepKind
  match: KeepMatch
  value: string
  note: string | null
  createdAt: string | null
  by: string | null
}

export interface CategoryRules {
  rulesCompanies: string[]
  canWrite: boolean
  canApprove: boolean
  stockSnapshot: string | null
  update: RulesRow[]
  proposals: RulesRow[]
  removals: RulesRow[]
  inquiry: InquiryRow[]
  numbers: NumberRow[]
  keeps: KeepRow[]
}

export const EMPTY_CATEGORY_RULES: CategoryRules = {
  rulesCompanies: [],
  canWrite: false,
  canApprove: false,
  stockSnapshot: null,
  update: [],
  proposals: [],
  removals: [],
  inquiry: [],
  numbers: [],
  keeps: [],
}

const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : [])
const s = (v: unknown): string => (v == null ? '' : String(v))
const sn = (v: unknown): string | null => {
  const x = s(v).trim()
  return x === '' ? null : x
}
const n = (v: unknown): number => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

const rulesRow = (x: Record<string, unknown>): RulesRow => ({
  id: n(x.id),
  co: s(x.co),
  sku: s(x.sku),
  name: s(x.name),
  wms: n(x.wms),
  code: sn(x.code),
  category: s(x.category),
  from: sn(x.from),
  source: sn(x.source),
  createdAt: sn(x.createdAt),
  lastStockAt: sn(x.lastStockAt),
})

export function parseCategoryRules(data: unknown): CategoryRules {
  if (!data || typeof data !== 'object') return EMPTY_CATEGORY_RULES
  const d = data as Record<string, unknown>
  return {
    rulesCompanies: Array.isArray(d.rulesCompanies) ? d.rulesCompanies.map(s) : [],
    canWrite: d.canWrite === true,
    canApprove: d.canApprove === true,
    stockSnapshot: sn(d.stockSnapshot),
    update: arr(d.update).map(rulesRow),
    proposals: arr(d.proposals).map(rulesRow),
    removals: arr(d.removals).map(rulesRow),
    inquiry: arr(d.inquiry).map(x => ({ co: s(x.co), sku: s(x.sku), name: s(x.name), wms: n(x.wms), oldCategory: sn(x.oldCategory) })),
    numbers: arr(d.numbers).map(x => ({ co: s(x.co), code: s(x.code), name: s(x.name) })),
    keeps: arr(d.keeps).map(x => ({
      id: n(x.id),
      co: s(x.co),
      table: x.table === 'mark' ? 'mark' : 'exemption',
      kind: x.kind === 'add' || x.kind === 'remove' || x.kind === 'presale' ? x.kind : 'both',
      match: x.match === 'prefix' ? 'prefix' : 'item',
      value: s(x.value),
      note: sn(x.note),
      createdAt: sn(x.createdAt),
      by: sn(x.by),
    })),
  }
}

export async function fetchCategoryRules(): Promise<CategoryRules> {
  const { data, error } = await supabase.rpc('get_category_rules')
  if (error) throw error
  return parseCategoryRules(data)
}

async function call(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return (data ?? {}) as Record<string, unknown>
}

export async function decideProposals(company: string, ids: number[], decision: 'approve' | 'reject'): Promise<{ done: number; skipped: number }> {
  const d = await call('category_rules_decide', { p_company: company, p_ids: ids, p_decision: decision })
  return { done: n(d.done), skipped: n(d.skipped) }
}

export async function addKeep(company: string, kind: KeepKind, match: KeepMatch, value: string, note: string | null = null): Promise<number> {
  const d = await call('category_rules_add_keep', { p_company: company, p_kind: kind, p_match: match, p_value: value, p_note: note })
  return n(d.done)
}

export async function removeKeep(company: string, table: KeepRow['table'], id: number): Promise<number> {
  const d = await call('category_rules_remove_keep', { p_company: company, p_table: table, p_id: id })
  return n(d.done)
}

export interface UploadRow {
  sku: string
  code: string
}

export interface UploadResult {
  accepted: number
  savedForLater: number
  rejected: (UploadRow & { reason: string })[]
}

/** The server takes at most this many rows in one call. */
export const UPLOAD_MAX_ROWS = 2000

export async function uploadInquiry(company: string, rows: UploadRow[]): Promise<UploadResult> {
  const d = await call('category_rules_upload', { p_company: company, p_rows: rows })
  return {
    accepted: n(d.accepted),
    savedForLater: n(d.savedForLater),
    rejected: arr(d.rejected).map(x => ({ sku: s(x.sku), code: s(x.code), reason: s(x.reason) })),
  }
}

/** A previewed ("view as") user sees only their companies and gets no buttons. */
export function maskCategoryRulesForPreview(d: CategoryRules, companies: readonly string[]): CategoryRules {
  const co = new Set(companies)
  const keep = <T extends { co: string }>(rows: T[]) => rows.filter(r => co.has(r.co))
  return {
    rulesCompanies: d.rulesCompanies.filter(c => co.has(c)),
    canWrite: false,
    canApprove: false,
    stockSnapshot: d.stockSnapshot,
    update: keep(d.update),
    proposals: keep(d.proposals),
    removals: keep(d.removals),
    inquiry: keep(d.inquiry),
    numbers: keep(d.numbers),
    keeps: keep(d.keeps),
  }
}

// ---------------------------------------------------------------- inquiry file

export const INQUIRY_SHEET = 'Needs category'
export const NUMBERS_SHEET = 'Valid categories'
export const INQUIRY_HEADERS = ['Item number', 'Item name', 'Stock', 'Old category', 'Category number'] as const
export const NUMBERS_HEADERS = ['Category number', 'Category name'] as const

export interface InquirySheet {
  sheet: string
  aoa: (string | number)[][]
  lists?: DropdownList[]
}

/** The category column offers "04 - name", so the name is seen while choosing and after. */
export function buildInquirySheets(rows: InquiryRow[], numbers: NumberRow[]): InquirySheet[] {
  const choices = [...numbers]
    .sort((a, b) => Number(a.code) - Number(b.code))
    .map(x => { const code = x.code.padStart(2, '0'); return [code, x.name, `${code} - ${x.name}`] })
  const needs: InquirySheet = { sheet: INQUIRY_SHEET, aoa: [[...INQUIRY_HEADERS], ...rows.map(r => [r.sku, r.name, r.wms, r.oldCategory ?? '', ''])] }
  if (rows.length && choices.length) {
    needs.lists = [{ ref: `E2:E${rows.length + 1}`, source: `'${NUMBERS_SHEET}'!$C$2:$C$${choices.length + 1}` }]
  }
  return [needs, { sheet: NUMBERS_SHEET, aoa: [[...NUMBERS_HEADERS, 'Choose from list'], ...choices] }]
}

/** "04 - name", "04" and 4 all mean category 4; anything else goes on as typed and is rejected. */
const categoryCode = (typed: string) => /^0*(\d+)\s*(?:-.*)?$/.exec(typed)?.[1] ?? typed

export interface ParsedUpload {
  rows: UploadRow[]
  /** Lines with an item number and no category number. */
  blank: number
  error: 'headers' | null
}

/** Excel hands numbers back as numeric cells and people add spaces; both become plain text. */
export function parseInquiryUpload(aoa: unknown[][]): ParsedUpload {
  const text = (v: unknown) => s(v).trim()
  const head = (aoa[0] ?? []).map(h => text(h).toLowerCase())
  const skuAt = head.indexOf(INQUIRY_HEADERS[0].toLowerCase())
  const codeAt = head.indexOf(INQUIRY_HEADERS[4].toLowerCase())
  if (skuAt < 0 || codeAt < 0) return { rows: [], blank: 0, error: 'headers' }
  const rows: UploadRow[] = []
  let blank = 0
  for (const line of aoa.slice(1)) {
    const sku = text(line?.[skuAt])
    if (!sku) continue
    const code = text(line?.[codeAt])
    if (code) rows.push({ sku, code: categoryCode(code) })
    else blank++
  }
  return { rows, blank, error: null }
}

// ---------------------------------------------------------------- screen helpers

/** The old tabs never show a company that has rules: its lists live in the rules screen. */
export function withoutCompanies(d: CategoryControlData, companies: readonly string[]): CategoryControlData {
  if (!companies.length) return d
  const out = new Set(companies)
  const keep = <T extends { co: string }>(rows: T[]) => rows.filter(r => !out.has(r.co))
  return {
    ...d,
    toDecide: keep(d.toDecide),
    restore: keep(d.restore),
    pending: keep(d.pending),
    history: keep(d.history),
    presale: keep(d.presale),
    exempt: keep(d.exempt),
    held: keep(d.held),
  }
}

/** Numbers on the Items index button: waiting for a person, waiting for the ERP, and held batches. */
export function buttonCounts(old: CategoryControlData, rules: CategoryRules | undefined, company: string): { toDecide: number; restore: number; held: number } {
  const count = <T extends { co: string }>(rows: T[]) => rows.filter(r => company === 'all' || r.co === company).length
  const rest = withoutCompanies(old, rules?.rulesCompanies ?? [])
  return {
    toDecide: count(rest.toDecide) + count(rules?.proposals ?? []),
    restore: count(rest.restore) + count(rules?.update ?? []),
    held: count(old.held),
  }
}

/** 'DD/MM/YYYY HH:MM' in local time; empty when unknown. */
export function formatStockTime(iso: string | null): string {
  const day = formatCcDate(iso)
  if (!day) return ''
  const d = new Date(iso as string)
  return `${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
