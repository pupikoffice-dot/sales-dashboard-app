// Flagged clients: admin API (Admin - tables > Flagged clients) and the read used by the client card.
// Every call is a database function that checks the caller itself (admins for the admin ones; the client-card gate for the card).
import { supabase } from './supabase'

export interface FlagReason { id: number; name: string; active: boolean; uses: number }
export interface ClientHitForFlag { clientId: string; name: string | null }
export interface FlagRow {
  id: number
  company: string
  clientId: string
  clientName: string | null
  checkName: string | null
  statusText: string | null
  reasonId: number
  reason: string
  note: string | null
  createdAt: string
  createdBy: string
  resolvedAt: string | null
  resolvedBy: string | null
}
/** One open flag as the client card shows it. */
export interface CardFlag { id: number; clientId: string; clientName: string | null; checkName: string | null; statusText: string | null; reason: string; note: string | null; createdAt: string }
export type FlagStatus = 'open' | 'resolved' | 'all'

/** A database function that returns null (not allowed) becomes an error the page can show. */
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  if (data === null || data === undefined) throw new Error('Not allowed')
  return data as T
}

export const listFlagReasons = () => call<FlagReason[]>('list_client_flag_reasons', {})
export const saveFlagReason = (id: number | null, name: string, active: boolean) =>
  call<number>('save_client_flag_reason', { p_id: id, p_name: name, p_active: active })
export const searchClientsToFlag = (company: string, query: string) =>
  call<ClientHitForFlag[]>('flag_search_clients', { p_company: company, p_query: query })
export const listFlags = (company: string | null, status: FlagStatus) =>
  call<FlagRow[]>('list_client_flags', { p_company: company, p_status: status })
export const addFlag = (company: string, clientId: string, clientName: string | null, reasonId: number, note: string, checkName: string, statusText: string) =>
  call<number>('add_client_flag', { p_company: company, p_client_id: clientId, p_client_name: clientName, p_reason_id: reasonId, p_note: note || null, p_check_name: checkName || null, p_status_text: statusText || null })
export const updateFlag = (id: number, reasonId: number, note: string, checkName: string, statusText: string) =>
  call<boolean>('update_client_flag', { p_id: id, p_reason_id: reasonId, p_note: note || null, p_check_name: checkName || null, p_status_text: statusText || null })
export const resolveFlag = (id: number, resolved: boolean) => call<boolean>('resolve_client_flag', { p_id: id, p_resolved: resolved })
export const deleteFlag = (id: number) => call<boolean>('delete_client_flag', { p_id: id })

/** Open flags of a client for the card. null = the card is not allowed (the card itself shows its own message then). */
export async function fetchCardFlags(company: string, clientId: string, asUser?: string | null): Promise<CardFlag[]> {
  const { data, error } = await supabase.rpc('get_client_flags', { p_company: company, p_client_id: clientId, p_as: asUser ?? null })
  if (error) throw new Error(error.message)
  return (data ?? []) as CardFlag[]
}
