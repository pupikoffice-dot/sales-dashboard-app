// AI assistant (chat). Answers come from the ai-assistant edge function, which reads data only with the caller's own login.
import { supabase } from './supabase'

export interface AiMessageMeta {
  mode?: 'lookup' | 'analysis'; routedBy?: string; model?: string; provider?: string; label?: string
  companies?: string[]; tools?: string[]; cost_usd?: number; ms?: number; note?: string; talk?: boolean
}
export interface AiMessage { id: number | null; role: 'user' | 'assistant'; content: string; meta: AiMessageMeta; feedback?: number | null }
export interface AiConversation { id: string; title: string; updated_at: string; user_id: string }

export const AI_COMPANY_NAMES: Record<string, string> = { pupik: 'Pupik', mt: 'Monkeytime', grow: 'Grow', gold: 'Goldbug' }

/** Companies the signed-in user may ask the assistant about (decided by the database, same as the data look-ups). */
export async function fetchMyCompanies(): Promise<string[]> {
  const { data, error } = await supabase.rpc('ai_my_access')
  if (error) throw error
  const list = (data as { companies?: unknown } | null)?.companies
  return Array.isArray(list) ? list.filter((c): c is string => typeof c === 'string' && c in AI_COMPANY_NAMES) : []
}

/** Talk mode: ask for a short spoken-style answer and, when a speech model is on, the answer as audio. */
export interface TalkOptions { lang: 'he' | 'en' }
export interface TalkReply { spoken?: string; audio?: string; audio_mime?: string }

export async function sendMessage(message: string, conversationId: string | null, deep: boolean, companies: string[], talk?: TalkOptions): Promise<{ conversation_id: string; message: AiMessage; talk?: TalkReply }> {
  const { data, error } = await supabase.functions.invoke('ai-assistant', { body: { message, conversation_id: conversationId, deep, companies, ...(talk ? { talk: true, lang: talk.lang } : {}) } })
  if (error) {
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { const j = await ctx.json(); if (j?.error) throw new Error(String(j.error)) } catch (e) { if (e instanceof Error && e.message) throw e }
    }
    throw error
  }
  const d = data as { conversation_id: string; message: { id: number | null; content: string; meta: AiMessageMeta } } & TalkReply
  return {
    conversation_id: d.conversation_id, message: { id: d.message.id, role: 'assistant', content: d.message.content, meta: d.message.meta ?? {} },
    ...(talk ? { talk: { spoken: d.spoken, audio: d.audio, audio_mime: d.audio_mime } } : {}),
  }
}

export async function fetchConversations(): Promise<AiConversation[]> {
  const { data, error } = await supabase.from('ai_conversations').select('id, title, updated_at, user_id').order('updated_at', { ascending: false }).limit(50)
  if (error) throw error
  return (data ?? []) as AiConversation[]
}

export async function fetchMessages(conversationId: string): Promise<AiMessage[]> {
  const { data, error } = await supabase.from('ai_messages').select('id, role, content, meta, feedback').eq('conversation_id', conversationId).order('id')
  if (error) throw error
  return (data ?? []) as AiMessage[]
}

export async function setFeedback(messageId: number, value: 1 | -1 | null): Promise<void> {
  const { error } = await supabase.from('ai_messages').update({ feedback: value }).eq('id', messageId)
  if (error) throw error
}

export async function deleteConversation(id: string): Promise<void> {
  const { error } = await supabase.from('ai_conversations').delete().eq('id', id)
  if (error) throw error
}
