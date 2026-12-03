// Time reports: reads (admins and super admins only, same rule as the data-health page).
import { supabase } from './supabase'
import type { DbRule, FileObservation } from './timeReports'

/** The data-health rules: which files exist, which are frozen, stopped or switched off. */
export async function fetchDbRules(): Promise<DbRule[]> {
  const { data, error } = await supabase.from('source_files').select('file_name, company, file_group, producer, rule_kind, active')
  if (error) throw error
  return (data ?? []) as DbRule[]
}

/** File time, load time and how often the file really changed, per file, from the sync's observations. */
export async function fetchFileObservations(files: string[]): Promise<FileObservation[]> {
  const { data, error } = await supabase.rpc('time_reports_status', { p_files: files })
  if (error) throw error
  return (data ?? []) as FileObservation[]
}
