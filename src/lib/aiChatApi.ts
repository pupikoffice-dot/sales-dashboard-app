// AI assistant (chat). Answers come from the ai-assistant edge function, which reads data only with the caller's own login.
import { supabase } from './supabase'

export interface AiMessageMeta {
  mode?: 'lookup' | 'analysis'; routedBy?: string; model?: string; provider?: string; label?: string
  tools?: string[]; cost_usd?: number; ms?: number; note?: string
}
export interface AiMessage { id: number | null; role: 'user' | 'assistant'; content: string; meta: AiMessageMeta; feedback?: number | null }
export interface AiConversation { id: string; title: string; updated_at: string; user_id: string }

export async function sendMessage(message: string, conversationId: string | null, deep: boolean): Promise<{ conversation_id: string; message: AiMessage }> {
  const { data, error } = await supabase.functions.invoke('ai-assistant', { body: { message, conversation_id: conversationId, deep } })
  if (error) {
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { const j = await ctx.json(); if (j?.error) throw new Error(String(j.error)) } catch (e) { if (e instanceof Error && e.message) throw e }
    }
    throw error
  }
  const d = data as { conversation_id: string; message: { id: number | null; content: string; meta: AiMessageMeta } }
  return { conversation_id: d.conversation_id, message: { id: d.message.id, role: 'assistant', content: d.message.content, meta: d.message.meta ?? {} } }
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
