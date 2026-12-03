// Time reports: which ERP report/file is produced how often, and did it last arrive on time.
//
// Three sources are combined (nothing here is invented):
//  1. REPORT_PLANS below = the planned schedule per report. Copied from the Task app definitions that the
//     smartpupik and main PC publish (status\tasks\*.json) and from the project docs (HANDOFF, PC-ROLES).
//     Each plan says where the schedule comes from (`source`).
//  2. The data-health rules table (source_files): which files exist, which are closed years / frozen / stopped.
//  3. The sync's per-file observations (source_file_observations): the file time and the load time.
//     They arrive through the time_reports_status RPC; before the first sync run they are missing and the
//     page shows "unknown" instead of guessing.
import type { MessageKey } from '../i18n/types'

export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'

/** Where a planned schedule comes from. taskApp = read from the Task app definition; docs = project docs and file
 *  times agree, but no Task app definition was found (Windows Task Scheduler or an ERP batch): confirm on smartpupik. */
export type ScheduleSource = 'taskApp' | 'docs' | 'manual' | 'none'

export type Cadence =
  /** Runs every `everyMin` minutes between `from` and `to` (HH:MM, inclusive) on `days`. */
  | { kind: 'interval'; everyMin: number; from: string; to: string; days: Weekday[]; graceMin?: number }
  /** Runs at fixed times of day on `days`. One day = a weekly job. */
  | { kind: 'daily'; times: string[]; days: Weekday[]; graceMin?: number }
  /** No schedule: somebody exports it by hand. Late only when older than `maxAgeDays`. */
  | { kind: 'manual'; maxAgeDays: number }
  /** Closed year or history: never expected to change. */
  | { kind: 'frozen' }
  /** The export was switched off on purpose (for example the Grow ERP exports). */
  | { kind: 'stopped' }

export type ReportFile = { file: string; company: string }

export type ReportPlan = {
  key: string
  labelKey: MessageKey
  files: ReportFile[]
  cadence: Cadence
  /** Which program produces the file, in plain words (proper names stay in English). */
  scheduler: string
  source: ScheduleSource
  /** Short extra remark (English; shown as a tooltip). */
  note?: string
}

// ---- the plan ---------------------------------------------------------------------------------------------------

const ALL: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
// Task app days [0,1,2,3,4,6] (Python weekday: 0 = Monday ... 6 = Sunday) = every day except Saturday.
const SUN_FRI: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri']
const SUN_THU: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu']
const co = (company: string, ...names: string[]): ReportFile[] => names.map(file => ({ file, company }))
const three = (prefix: string, suffix = '.xls'): ReportFile[] => [
  ...co('pupik', `${prefix}pupik${suffix}`), ...co('mt', `${prefix}mt${suffix}`), ...co('gold', `${prefix}gold${suffix}`),
]
const SMART = 'Task app (smartpupik): '
const MAIN = 'Task app (main PC): '

const P1: Cadence = { kind: 'interval', everyMin: 90, from: '08:00', to: '18:00', days: SUN_FRI }

export const REPORT_PLANS: ReportPlan[] = [
  { key: 'sales891', labelKey: 'timeReports.r.sales891', files: three('rep891'), cadence: P1, source: 'taskApp',
    scheduler: SMART + 'Sales Dash P1- Data' },
  { key: 'deliveries720', labelKey: 'timeReports.r.deliveries720', files: three('720'), cadence: P1, source: 'taskApp',
    scheduler: SMART + 'Sales Dash P1- Data' },
  { key: 'orders721', labelKey: 'timeReports.r.orders721', files: [...co('pupik', '721pupik.xls'), ...co('mt', '721mt.xls'), ...co('gold', '721gold.xls')],
    cadence: P1, source: 'taskApp', scheduler: SMART + 'Sales Dash P1- Data' },
  { key: 'receipts008', labelKey: 'timeReports.r.receipts008', files: [...co('pupik', 'collectyear008pupik.xls'), ...co('mt', 'collectyear008mt.xls')],
    cadence: P1, source: 'taskApp', scheduler: SMART + 'Sales Dash P1- Data' },
  { key: 'orders722', labelKey: 'timeReports.r.orders722', files: three('722'),
    cadence: { kind: 'interval', everyMin: 90, from: '09:00', to: '18:00', days: SUN_FRI }, source: 'taskApp',
    scheduler: SMART + 'Run Rep722 all' },
  { key: 'purchases895', labelKey: 'timeReports.r.purchases895', files: three('rep895'),
    cadence: { kind: 'interval', everyMin: 90, from: '08:00', to: '20:00', days: SUN_FRI }, source: 'taskApp',
    scheduler: SMART + 'Rep895 purchases (OMEGA)' },
  { key: 'orders724', labelKey: 'timeReports.r.orders724', files: three('724'),
    cadence: { kind: 'daily', times: ['09:00'], days: ['sat'] }, source: 'taskApp',
    scheduler: SMART + 'Weekly 724 yearly orders (OMEGA)' },
  { key: 'sales894', labelKey: 'timeReports.r.sales894', files: three('rep894'),
    cadence: { kind: 'daily', times: ['21:00'], days: ['fri'] }, source: 'taskApp',
    scheduler: SMART + 'Weekly 894 yearly sales (OMEGA)' },
  { key: 'returns897', labelKey: 'timeReports.r.returns897', files: [...co('pupik', 'rep897pupik.xls'), ...co('mt', 'rep897mt.xls')],
    cadence: { kind: 'daily', times: ['21:00'], days: ['fri'] }, source: 'taskApp',
    scheduler: SMART + 'Weekly 894 yearly sales (OMEGA), step Rep897' },
  { key: 'imports896', labelKey: 'timeReports.r.imports896', files: three('rep896'),
    cadence: { kind: 'daily', times: ['22:30'], days: ['fri'] }, source: 'taskApp',
    scheduler: SMART + 'Rep896 yearly purchases (OMEGA)' },
  { key: 'debt', labelKey: 'timeReports.r.debt', files: [...co('pupik', 'Debtpupik.xls'), ...co('mt', 'Debtmt.xls')],
    cadence: { kind: 'daily', times: ['23:00'], days: ['fri'], graceMin: 120 }, source: 'taskApp',
    scheduler: SMART + 'NextERP debt aging (007)',
    note: 'The task is started every night at 23:00 but writes the files only once per Friday (retried on later nights if it failed). Two reports of 8 to 20 minutes each.' },
  { key: 'debtWorkbook', labelKey: 'timeReports.r.debtWorkbook', files: co('', 'Debt clients.xlsm'),
    cadence: { kind: 'manual', maxAgeDays: 35 }, source: 'manual',
    scheduler: 'Edited by hand; main PC Task app "Copy debt clients file" copies it daily 08:21' },
  { key: 'items103', labelKey: 'timeReports.r.items103', files: [...co('pupik', 'item103pupik.xls'), ...co('mt', 'item103mt.xls'), ...co('gold', 'item103gold.xls')],
    cadence: { kind: 'daily', times: ['06:00', '12:30'], days: SUN_FRI }, source: 'taskApp',
    scheduler: SMART + 'Daily items 103 + 907 (06:00) and Rep103 midday export (12:30)' },
  { key: 'items104', labelKey: 'timeReports.r.items104', files: [...co('pupik', 'item104pupik.xls'), ...co('mt', 'item104mt.xls')],
    cadence: { kind: 'daily', times: ['12:30'], days: SUN_FRI }, source: 'docs',
    scheduler: SMART + 'Rep103 midday export (also writes 104)',
    note: 'File times match the midday export; no separate Task app entry for 104. Confirm on smartpupik.' },
  { key: 'prices907', labelKey: 'timeReports.r.prices907', files: [...co('pupik', 'REP907pupik.xls'), ...co('mt', 'REP907mt.xls'), ...co('gold', 'REP907gold.xls')],
    cadence: { kind: 'daily', times: ['06:00'], days: SUN_FRI }, source: 'taskApp',
    scheduler: SMART + 'Daily items 103 + 907' },
  { key: 'stock000', labelKey: 'timeReports.r.stock000', files: [...co('pupik', '000pupik.xls'), ...co('mt', '000mt.xls')],
    cadence: { kind: 'interval', everyMin: 120, from: '07:00', to: '22:00', days: SUN_FRI, graceMin: 60 }, source: 'docs',
    scheduler: SMART + 'Copy WMS pupik and MT (copies the WMS file every 30 min)',
    note: 'The file time is the time of the WMS source file, which the warehouse system writes about every 2 hours. Confirm on smartpupik.' },
  { key: 'clients101', labelKey: 'timeReports.r.clients101', files: [...co('pupik', 'acc101pupik.xls'), ...co('mt', 'acc101mt.xls'), ...co('gold', 'acc101gold.xls')],
    cadence: { kind: 'daily', times: ['21:00'], days: SUN_FRI }, source: 'taskApp',
    scheduler: SMART + 'Daily client export (ACC101all)' },
  { key: 'deliveries893', labelKey: 'timeReports.r.deliveries893', files: [...co('pupik', 'rep893pupik.xls'), ...co('mt', 'rep893mt.xls')],
    cadence: { kind: 'daily', times: ['03:30'], days: SUN_FRI, graceMin: 120 }, source: 'docs',
    scheduler: 'ERP user "aski" nightly batch (not ours)',
    note: 'Written by the ERP user aski around 03:36. Not in the Task app. Confirm with whoever owns that batch.' },
  { key: 'expenses801', labelKey: 'timeReports.r.expenses801', files: [...co('pupik', 'acc801pupik.xls'), ...co('mt', 'acc801mt.xls'), ...co('baloo', 'acc801baloo.xls')],
    cadence: { kind: 'daily', times: ['23:45'], days: SUN_THU, graceMin: 90 }, source: 'docs',
    scheduler: 'smartpupik task REPacc801dash (batch REPacc801dash.BAT)',
    note: 'Not in the Task app; the owner created it on smartpupik (HANDOFF). Confirm in the Windows Task Scheduler on smartpupik.' },
  { key: 'stock902', labelKey: 'timeReports.r.stock902', files: co('gold', 'stock902gold.xls'),
    cadence: { kind: 'interval', everyMin: 120, from: '07:30', to: '17:30', days: SUN_FRI, graceMin: 60 }, source: 'docs',
    scheduler: 'smartpupik task REP902 Goldbug stock (batch REP902.BAT)',
    note: 'Not in the Task app; "every 2 hours from 07:30" is from HANDOFF and the file times. The end time is a guess. Confirm on smartpupik.' },
  { key: 'supplier063', labelKey: 'timeReports.r.supplier063', files: three('REP063'),
    cadence: { kind: 'daily', times: ['23:30'], days: SUN_FRI }, source: 'taskApp',
    scheduler: SMART + 'Daily supplier orders + invoices (063/064)' },
  { key: 'supplier064', labelKey: 'timeReports.r.supplier064', files: three('REP064'),
    cadence: { kind: 'daily', times: ['23:30'], days: SUN_FRI }, source: 'taskApp',
    scheduler: SMART + 'Daily supplier orders + invoices (063/064)' },
  { key: 'tsomet', labelKey: 'timeReports.r.tsomet', files: co('mt', 'tsomet/sales.xlsx'),
    cadence: { kind: 'daily', times: ['06:15'], days: SUN_FRI }, source: 'taskApp',
    scheduler: MAIN + 'Segment sales report (tsomet)' },
  { key: 'sales854', labelKey: 'timeReports.r.sales854', files: [...co('pupik', '854PUP.xls'), ...co('mt', '854MT.xls')],
    cadence: { kind: 'manual', maxAgeDays: 35 }, source: 'manual', scheduler: 'By hand: REP855&854ALL.BAT' },
  { key: 'returns855', labelKey: 'timeReports.r.returns855', files: [...co('pupik', '855PUP.xls'), ...co('mt', '855MT.xls')],
    cadence: { kind: 'manual', maxAgeDays: 35 }, source: 'manual', scheduler: 'By hand: REP855&854ALL.BAT' },
  { key: 'sales887', labelKey: 'timeReports.r.sales887', files: three('887'),
    cadence: { kind: 'manual', maxAgeDays: 35 }, source: 'manual', scheduler: 'By hand, main PC: BDS organizational Examine all' },
  { key: 'sales888', labelKey: 'timeReports.r.sales888', files: three('888'),
    cadence: { kind: 'manual', maxAgeDays: 35 }, source: 'manual', scheduler: 'By hand, main PC: BDS organizational Examine all' },
  { key: 'growStopped', labelKey: 'timeReports.r.growStopped',
    files: [...co('grow', '721grow.xls', 'rep891grow.xls', 'collectyear008grow.xls', 'acc101grow.xls', '854grow.xls')],
    cadence: { kind: 'stopped' }, source: 'none', scheduler: 'None: the Grow exports stopped' },
]

// ---- time maths in Israel time (the schedules are written in local clock time) --------------------------------

const TZ = 'Asia/Jerusalem'
const wallFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})

function wallParts(ms: number): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const o: Record<string, number> = {}
  for (const p of wallFmt.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value)
  return { y: o.year, m: o.month, d: o.day, h: o.hour, mi: o.minute, s: o.second }
}

function offsetMs(ms: number): number {
  const p = wallParts(ms)
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000
}

/** The instant (ms) of a wall-clock time in Israel. */
export function israelTimeToMs(y: number, m: number, d: number, h: number, mi: number): number {
  const guess = Date.UTC(y, m - 1, d, h, mi)
  return guess - offsetMs(guess - offsetMs(guess))
}

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** All planned run times from about 10 days before `nowMs` to 10 days after, oldest first. */
export function plannedRuns(c: Cadence, nowMs: number): number[] {
  if (c.kind !== 'interval' && c.kind !== 'daily') return []
  const today = wallParts(nowMs)
  const out: number[] = []
  for (let k = -10; k <= 10; k++) {
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + k))
    if (!c.days.includes(ALL[day.getUTCDay()])) continue
    const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate()
    const clock: number[] = []
    if (c.kind === 'daily') for (const t of c.times) clock.push(minutes(t))
    else for (let t = minutes(c.from); t <= minutes(c.to); t += c.everyMin) clock.push(t)
    for (const t of clock) out.push(israelTimeToMs(y, m, d, Math.floor(t / 60), t % 60))
  }
  return out.sort((a, b) => a - b)
}

// ---- status -------------------------------------------------------------------------------------------------------

export type Status =
  | 'ok'        // arrived since the last planned run (or, for manual files, younger than the limit)
  | 'late'      // the last planned run is over (plus grace) and the file is older than that run
  | 'never'     // the sync has seen other files but never this one
  | 'unknown'   // the sync has not recorded any file times yet
  | 'frozen'    // closed year / history: not expected to change
  | 'stopped'   // export switched off on purpose
  | 'unplanned' // a file the data-health rules know, but no schedule is written down for it

export type Evaluation = {
  status: Status
  /** The planned run that the file should have caught up with (null = none / not applicable). */
  dueAt: number | null
  /** The next planned run after now (null = none / manual). */
  nextAt: number | null
}

const DEFAULT_GRACE_INTERVAL_MIN = 45
const DEFAULT_GRACE_DAILY_MIN = 60

/**
 * ok / late for one file. `savedAtMs` is the time the file was written (ms, null = never seen).
 * Late = the last planned run started more than the grace time ago and the file is older than that run.
 */
export function evaluate(c: Cadence | null, savedAtMs: number | null, nowMs: number, syncHasData = true): Evaluation {
  if (!c) return { status: 'unplanned', dueAt: null, nextAt: null }
  if (c.kind === 'frozen') return { status: 'frozen', dueAt: null, nextAt: null }
  if (c.kind === 'stopped') return { status: 'stopped', dueAt: null, nextAt: null }
  if (savedAtMs === null) return { status: syncHasData ? 'never' : 'unknown', dueAt: null, nextAt: null }
  if (c.kind === 'manual') {
    const late = nowMs - savedAtMs > c.maxAgeDays * 86_400_000
    return { status: late ? 'late' : 'ok', dueAt: null, nextAt: null }
  }
  const runs = plannedRuns(c, nowMs)
  const prev = [...runs].reverse().find(r => r <= nowMs) ?? null
  const next = runs.find(r => r > nowMs) ?? null
  const grace = (c.graceMin ?? (c.kind === 'interval' ? DEFAULT_GRACE_INTERVAL_MIN : DEFAULT_GRACE_DAILY_MIN)) * 60_000
  const late = prev !== null && nowMs > prev + grace && savedAtMs < prev
  return { status: late ? 'late' : 'ok', dueAt: prev, nextAt: next }
}

// ---- rows -------------------------------------------------------------------------------------------------------

/** What the data-health rules table says about one file (only the columns used here). */
export type DbRule = { file_name: string; company: string | null; file_group: string; producer: string; rule_kind: string; active: boolean }

/** One row of the time_reports_status RPC. */
export type FileObservation = {
  file_name: string
  file_saved_at: string | null
  last_seen_at: string | null
  loaded_at: string | null
  rows_loaded: number | null
  saves_30d: number
}

export type ReportRow = {
  /** lower-case file name, unique */
  id: string
  file: string
  company: string
  labelKey: MessageKey | null
  /** shown when there is no label key (files known only from the data-health rules) */
  fallbackLabel: string
  cadence: Cadence | null
  scheduler: string
  source: ScheduleSource
  note: string | null
  savedAt: number | null
  loadedAt: number | null
  rowsLoaded: number | null
  saves30: number
  status: Status
  dueAt: number | null
  nextAt: number | null
}

const toMs = (v: string | null | undefined): number | null => {
  if (!v) return null
  const n = new Date(v).getTime()
  return Number.isNaN(n) ? null : n
}

/** Every file name the page needs observations for. */
export function wantedFiles(rules: DbRule[]): string[] {
  const names = new Set<string>()
  for (const p of REPORT_PLANS) for (const f of p.files) names.add(f.file)
  for (const r of rules) names.add(r.file_name)
  return [...names].sort()
}

export function buildRows(rules: DbRule[], observations: FileObservation[], nowMs: number): ReportRow[] {
  const obs = new Map(observations.map(o => [o.file_name.toLowerCase(), o]))
  const syncHasData = observations.some(o => o.last_seen_at !== null)
  const rows: ReportRow[] = []
  const seen = new Set<string>()

  const make = (
    file: string, company: string, labelKey: MessageKey | null, fallbackLabel: string, cadence: Cadence | null,
    scheduler: string, source: ScheduleSource, note: string | null,
  ): ReportRow => {
    const o = obs.get(file.toLowerCase())
    const savedAt = toMs(o?.file_saved_at)
    const ev = evaluate(cadence, savedAt, nowMs, syncHasData)
    return {
      id: file.toLowerCase(), file, company, labelKey, fallbackLabel, cadence, scheduler, source, note,
      savedAt, loadedAt: toMs(o?.loaded_at), rowsLoaded: o?.rows_loaded ?? null, saves30: o?.saves_30d ?? 0,
      status: ev.status, dueAt: ev.dueAt, nextAt: ev.nextAt,
    }
  }

  for (const p of REPORT_PLANS) {
    for (const f of p.files) {
      seen.add(f.file.toLowerCase())
      rows.push(make(f.file, f.company, p.labelKey, '', p.cadence, p.scheduler, p.source, p.note ?? null))
    }
  }
  for (const r of rules) {
    const id = r.file_name.toLowerCase()
    if (seen.has(id) || !r.active) continue
    seen.add(id)
    const frozen = r.rule_kind === 'frozen' || r.file_group === 'frozen'
    const stopped = r.file_group === 'known_broken'
    const cadence: Cadence | null = frozen ? { kind: 'frozen' } : stopped ? { kind: 'stopped' } : null
    rows.push(make(
      r.file_name, r.company ?? '',
      frozen ? 'timeReports.r.closedYears' : stopped ? 'timeReports.r.growStopped' : 'timeReports.r.other', '',
      cadence, r.producer, 'none', null,
    ))
  }
  return rows
}

/** Sort order for the table: problems first, then by file. */
const STATUS_ORDER: Record<Status, number> = { late: 0, never: 1, unknown: 2, unplanned: 3, ok: 4, stopped: 5, frozen: 6 }
export function sortRows(rows: ReportRow[]): ReportRow[] {
  return [...rows].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.file.localeCompare(b.file))
}

export function companyName(c: string): string {
  const k = c.toLowerCase()
  if (k === 'pupik') return 'Pupik'
  if (k === 'mt') return 'Monkeytime'
  if (k === 'gold') return 'Goldbug'
  if (k === 'grow') return 'Grow'
  if (k === 'baloo') return 'Baloo'
  return c || '-'
}

/** True when the row is part of the main list (history and stopped files are hidden unless asked for). */
export function isActiveRow(r: ReportRow): boolean {
  return r.status !== 'frozen' && r.status !== 'stopped'
}

export function dayName(d: Weekday): MessageKey {
  return `timeReports.day.${d}` as MessageKey
}

/** The weekday set as a short key when it has a common name (Sun-Fri, Sun-Thu, every day), else null. */
export function daysPreset(days: Weekday[]): 'sunFri' | 'sunThu' | 'every' | null {
  const key = ALL.filter(d => days.includes(d)).join(',')
  if (key === 'sun,mon,tue,wed,thu,fri') return 'sunFri'
  if (key === 'sun,mon,tue,wed,thu') return 'sunThu'
  if (days.length === 7) return 'every'
  return null
}

export const WEEKDAYS: Weekday[] = ALL
