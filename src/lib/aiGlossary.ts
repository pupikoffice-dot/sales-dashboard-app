// Admin tables -> AI glossary: business terms and rules the AI reads before answering (super admins only; table ai_glossary).
import { supabase } from './supabase'

export interface GlossaryEntry { id: number; term: string; meaning: string; enabled: boolean }

export async function listGlossary(): Promise<GlossaryEntry[]> {
  const { data, error } = await supabase.from('ai_glossary').select('id, term, meaning, enabled').order('term')
  if (error) throw error
  return (data ?? []) as GlossaryEntry[]
}
export async function addGlossary(term: string, meaning: string) {
  const { error } = await supabase.from('ai_glossary').insert({ term: term.trim(), meaning: meaning.trim() })
  if (error) throw error
}
export async function updateGlossary(id: number, patch: Partial<Omit<GlossaryEntry, 'id'>>) {
  const { error } = await supabase.from('ai_glossary').update(patch).eq('id', id)
  if (error) throw error
}
export async function deleteGlossary(id: number) {
  const { error } = await supabase.from('ai_glossary').delete().eq('id', id)
  if (error) throw error
}
