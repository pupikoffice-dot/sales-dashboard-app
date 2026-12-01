/**
 * When may the dashboard copy kept on this device stand in for a fresh download?
 *
 * The database gives a cheap "data version" (get_dashboard_data_version: write counters of every table the download
 * reads, the user's own permissions and the text of the download functions). The version is saved with each download.
 * On the next open, if the version is unchanged the saved copy is exactly what a new download would bring, so the
 * 13+ calls are skipped. It only ever errs towards downloading: any doubt means "download".
 */

/** Longest a saved copy may be reused without a real download, even when the version says nothing changed. */
export const SAVED_COPY_MAX_AGE_MS = 6 * 60 * 60 * 1000

export interface SavedCopyInfo {
  /** When the download was saved (ms since epoch). */
  savedAt: number
  /** The data version that was current just before that download started. */
  version?: string
  /** The years the saved sales pages cover (missing = an older or unscoped download). */
  years?: number[]
}

const sameYears = (a: readonly number[], b: readonly number[]) => {
  if (a.length !== b.length) return false
  const x = [...a].sort((p, q) => p - q)
  const y = [...b].sort((p, q) => p - q)
  return x.every((v, i) => v === y[i])
}

/** True only when the saved copy has the same data version, covers exactly the years wanted now, and is young enough. */
export function canReuseSavedCopy(
  saved: SavedCopyInfo | null | undefined,
  currentVersion: string | null | undefined,
  wantedYears: readonly number[],
  now: number = Date.now(),
): boolean {
  if (!saved || !currentVersion || !saved.version) return false
  if (saved.version !== currentVersion) return false
  if (!saved.years || !sameYears(saved.years, wantedYears)) return false
  const age = now - saved.savedAt
  return age >= 0 && age <= SAVED_COPY_MAX_AGE_MS
}
