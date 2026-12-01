import { describe, expect, it } from 'vitest'
import { canReuseSavedCopy, SAVED_COPY_MAX_AGE_MS } from './savedCopy'

const NOW = 1_800_000_000_000
const saved = (over: Partial<{ savedAt: number; version: string; years: number[] }> = {}) => ({
  savedAt: NOW - 60_000,
  version: 'abc',
  years: [2026, 2025],
  ...over,
})

describe('canReuseSavedCopy', () => {
  it('reuses a young copy with the same version and the same years', () => {
    expect(canReuseSavedCopy(saved(), 'abc', [2026, 2025], NOW)).toBe(true)
  })
  it('ignores the order of the years', () => {
    expect(canReuseSavedCopy(saved({ years: [2025, 2026] }), 'abc', [2026, 2025], NOW)).toBe(true)
  })
  it('downloads when the data version changed', () => {
    expect(canReuseSavedCopy(saved(), 'xyz', [2026, 2025], NOW)).toBe(false)
  })
  it('downloads when the current version is unknown (call failed, function missing)', () => {
    expect(canReuseSavedCopy(saved(), null, [2026, 2025], NOW)).toBe(false)
    expect(canReuseSavedCopy(saved(), undefined, [2026, 2025], NOW)).toBe(false)
  })
  it('downloads when the saved copy has no version (older save)', () => {
    expect(canReuseSavedCopy(saved({ version: undefined }), 'abc', [2026, 2025], NOW)).toBe(false)
  })
  it('downloads when the year moved on (new year) or the saved years are unknown', () => {
    expect(canReuseSavedCopy(saved(), 'abc', [2027, 2026], NOW)).toBe(false)
    expect(canReuseSavedCopy(saved({ years: undefined }), 'abc', [2026, 2025], NOW)).toBe(false)
    expect(canReuseSavedCopy(saved({ years: [2026] }), 'abc', [2026, 2025], NOW)).toBe(false)
  })
  it('downloads when the copy is older than the limit, even if the version is the same', () => {
    expect(canReuseSavedCopy(saved({ savedAt: NOW - SAVED_COPY_MAX_AGE_MS - 1 }), 'abc', [2026, 2025], NOW)).toBe(false)
    expect(canReuseSavedCopy(saved({ savedAt: NOW - SAVED_COPY_MAX_AGE_MS }), 'abc', [2026, 2025], NOW)).toBe(true)
  })
  it('downloads when the saved time is in the future (clock changed)', () => {
    expect(canReuseSavedCopy(saved({ savedAt: NOW + 5_000 }), 'abc', [2026, 2025], NOW)).toBe(false)
  })
  it('downloads when there is no saved copy', () => {
    expect(canReuseSavedCopy(null, 'abc', [2026, 2025], NOW)).toBe(false)
  })
})
