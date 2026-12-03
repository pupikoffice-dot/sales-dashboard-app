import { describe, expect, it } from 'vitest'
import { buildRows, evaluate, israelTimeToMs, plannedRuns, REPORT_PLANS, type Cadence, type DbRule } from './timeReports'

// Israel is UTC+2 in winter, UTC+3 in summer. Helper: wall-clock Israel time -> ms.
const at = (y: number, m: number, d: number, h: number, mi = 0) => israelTimeToMs(y, m, d, h, mi)
// 2026-12-01 is a Tuesday. 2026-12-04 Friday, 2026-12-05 Saturday, 2026-12-06 Sunday.

const P1: Cadence = { kind: 'interval', everyMin: 90, from: '08:00', to: '18:00', days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri'] }
const DEBT: Cadence = { kind: 'daily', times: ['23:00'], days: ['fri'], graceMin: 120 }

describe('israelTimeToMs', () => {
  it('uses winter and summer time', () => {
    expect(at(2026, 12, 1, 12, 0)).toBe(Date.UTC(2026, 11, 1, 10, 0))
    expect(at(2026, 7, 1, 6, 0)).toBe(Date.UTC(2026, 6, 1, 3, 0))
  })
})

describe('plannedRuns', () => {
  it('lists the interval slots of one day', () => {
    const runs = plannedRuns(P1, at(2026, 12, 1, 12)).filter(r => r >= at(2026, 12, 1, 0) && r < at(2026, 12, 2, 0))
    expect(runs).toHaveLength(7)
    expect(runs[0]).toBe(at(2026, 12, 1, 8, 0))
    expect(runs[6]).toBe(at(2026, 12, 1, 17, 0))
  })
  it('has no runs for manual or frozen', () => {
    expect(plannedRuns({ kind: 'manual', maxAgeDays: 35 }, Date.now())).toEqual([])
    expect(plannedRuns({ kind: 'frozen' }, Date.now())).toEqual([])
  })
})

describe('evaluate: interval job (every 90 min, 08-18, Sun-Fri)', () => {
  it('is ok when the file arrived after the last run', () => {
    const r = evaluate(P1, at(2026, 12, 1, 17, 9), at(2026, 12, 1, 17, 35))
    expect(r.status).toBe('ok')
    expect(r.dueAt).toBe(at(2026, 12, 1, 17, 0))
    expect(r.nextAt).toBe(at(2026, 12, 2, 8, 0))
  })
  it('is still ok inside the grace time after a run started', () => {
    expect(evaluate(P1, at(2026, 12, 1, 15, 40), at(2026, 12, 1, 17, 20)).status).toBe('ok')
  })
  it('is late when the last run did not produce a file', () => {
    expect(evaluate(P1, at(2026, 12, 1, 15, 40), at(2026, 12, 1, 18, 0)).status).toBe('late')
  })
  it('is not late overnight', () => {
    expect(evaluate(P1, at(2026, 12, 1, 17, 10), at(2026, 12, 2, 7, 0)).status).toBe('ok')
  })
  it('is late again once the first morning run was missed', () => {
    expect(evaluate(P1, at(2026, 12, 1, 17, 10), at(2026, 12, 2, 9, 0)).status).toBe('late')
  })
  it('is not late on Saturday and expects Sunday 08:00 next', () => {
    const r = evaluate(P1, at(2026, 12, 4, 17, 10), at(2026, 12, 5, 12, 0))
    expect(r.status).toBe('ok')
    expect(r.nextAt).toBe(at(2026, 12, 6, 8, 0))
  })
})

describe('evaluate: weekly job (debt, Friday 23:00)', () => {
  const saved = at(2026, 11, 27, 23, 6)
  it('is ok on Thursday and expects next Friday', () => {
    const r = evaluate(DEBT, saved, at(2026, 12, 3, 10, 0))
    expect(r.status).toBe('ok')
    expect(r.nextAt).toBe(at(2026, 12, 4, 23, 0))
  })
  it('is ok during the Friday run (inside grace)', () => {
    expect(evaluate(DEBT, saved, at(2026, 12, 4, 23, 30)).status).toBe('ok')
  })
  it('is late on Saturday if Friday produced nothing', () => {
    expect(evaluate(DEBT, saved, at(2026, 12, 5, 10, 0)).status).toBe('late')
  })
  it('is ok on Saturday if Friday produced the file', () => {
    expect(evaluate(DEBT, at(2026, 12, 4, 23, 12), at(2026, 12, 5, 10, 0)).status).toBe('ok')
  })
})

describe('evaluate: other kinds', () => {
  it('manual files are late only after the age limit and have no next run', () => {
    const c: Cadence = { kind: 'manual', maxAgeDays: 35 }
    expect(evaluate(c, at(2026, 11, 21, 12), at(2026, 12, 1, 12))).toEqual({ status: 'ok', dueAt: null, nextAt: null })
    expect(evaluate(c, at(2026, 10, 1, 12), at(2026, 12, 1, 12)).status).toBe('late')
  })
  it('frozen and stopped are never late', () => {
    expect(evaluate({ kind: 'frozen' }, 0, Date.now()).status).toBe('frozen')
    expect(evaluate({ kind: 'stopped' }, null, Date.now()).status).toBe('stopped')
  })
  it('never vs unknown when no file time exists', () => {
    expect(evaluate(P1, null, Date.now(), true).status).toBe('never')
    expect(evaluate(P1, null, Date.now(), false).status).toBe('unknown')
  })
  it('a file without a written schedule is unplanned', () => {
    expect(evaluate(null, 5, Date.now()).status).toBe('unplanned')
  })
})

describe('buildRows', () => {
  const now = at(2026, 12, 1, 17, 35)
  const rules: DbRule[] = [
    { file_name: 'rep891pupik.xls', company: 'pupik', file_group: 'p1', producer: 'x', rule_kind: 'age', active: true },
    { file_name: 'rep891pupik2024.xls', company: 'pupik', file_group: 'frozen', producer: 'manual', rule_kind: 'frozen', active: true },
    { file_name: 'oldthing.xls', company: 'mt', file_group: 'misc', producer: 'who knows', rule_kind: 'age', active: true },
    { file_name: 'off.xls', company: 'mt', file_group: 'misc', producer: 'x', rule_kind: 'age', active: false },
    { file_name: 'broken.xls', company: 'grow', file_group: 'known_broken', producer: 'none', rule_kind: 'age', active: true },
  ]
  it('uses the plan, adds frozen and unplanned files from the rules and skips inactive ones', () => {
    const rows = buildRows(rules, [], now)
    const by = (f: string) => rows.find(r => r.file === f)
    expect(by('rep891pupik.xls')?.cadence?.kind).toBe('interval')
    expect(by('rep891pupik2024.xls')?.status).toBe('frozen')
    expect(by('oldthing.xls')?.status).toBe('unplanned')
    expect(by('oldthing.xls')?.cadence).toBeNull()
    expect(by('off.xls')).toBeUndefined()
    expect(by('broken.xls')?.status).toBe('stopped')
    expect(rows.filter(r => r.file.toLowerCase() === 'rep891pupik.xls')).toHaveLength(1)
  })
  it('without any sync data every planned file is unknown; with some it is never, ok or late', () => {
    expect(buildRows(rules, [], now).find(r => r.file === 'rep891mt.xls')?.status).toBe('unknown')
    const obs = [
      {
        file_name: 'REP891PUPIK.xls', file_saved_at: new Date(at(2026, 12, 1, 17, 9)).toISOString(),
        last_seen_at: new Date(now).toISOString(), loaded_at: new Date(now).toISOString(), rows_loaded: 10, saves_30d: 150,
      },
    ]
    const rows = buildRows(rules, obs, now)
    expect(rows.find(r => r.file === 'rep891pupik.xls')?.status).toBe('ok')
    expect(rows.find(r => r.file === 'rep891pupik.xls')?.rowsLoaded).toBe(10)
    expect(rows.find(r => r.file === 'rep891mt.xls')?.status).toBe('never')
  })
})

describe('REPORT_PLANS', () => {
  it('lists every file once', () => {
    const names = REPORT_PLANS.flatMap(p => p.files.map(f => f.file.toLowerCase()))
    expect(new Set(names).size).toBe(names.length)
  })
})
