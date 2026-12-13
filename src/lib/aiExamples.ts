// Admin tables -> AI examples: questions people thumbed up, waiting for the owner's approval (super admins only; table ai_examples).
import { supabase } from './supabase'

export type ExampleStatus = 'pending' | 'approved' | 'rejected'
export interface AiExampleRow { id: number; question: string; note: string; tools: string[]; companies: string[]; status: ExampleStatus; created_at: string }

export async function listExamples(): Promise<AiExampleRow[]> {
  const { data, error } = await supabase.from('ai_examples').select('id, question, note, tools, companies, status, created_at').order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  return (data ?? []) as AiExampleRow[]
}
export async function updateExample(id: number, patch: Partial<Pick<AiExampleRow, 'question' | 'note' | 'status'>>) {
  const { error } = await supabase.from('ai_examples').update(patch).eq('id', id)
  if (error) throw error
}
export async function deleteExample(id: number) {
  const { error } = await supabase.from('ai_examples').delete().eq('id', id)
  if (error) throw error
}
