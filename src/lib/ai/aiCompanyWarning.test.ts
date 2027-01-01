import { describe, expect, it } from 'vitest'
import { runChat, untickedCompanies, type ChatInput } from '../../../supabase/functions/_shared/ai/chat.ts'
import type { Candidate } from '../../../supabase/functions/_shared/ai/call.ts'
import type { ModelRow, ProviderRow } from '../../../supabase/functions/_shared/ai/types.ts'

const all = ['pupik', 'mt', 'grow', 'gold']

describe('companies named in the question but not ticked', () => {
  it('finds them in English and Hebrew', () => {
    expect(untickedCompanies("How did Pupik's Funko stock change?", ['mt'], all)).toEqual(['pupik'])
    expect(untickedCompanies('מה המלאי של פופיק?', ['mt'], all)).toEqual(['pupik'])
    expect(untickedCompanies('מכירות של מאנקיטיים', ['pupik'], all)).toEqual(['mt'])
    expect(untickedCompanies('Monkey Time and Goldbug sales', ['pupik'], all)).toEqual(['mt', 'gold'])
  })
  it('says nothing when the company is ticked, not named, or not the user\'s to see', () => {
    expect(untickedCompanies('Pupik stock', ['pupik', 'mt'], all)).toEqual([])
    expect(untickedCompanies('Funko stock', ['mt'], all)).toEqual([])
    expect(untickedCompanies('Pupik stock', ['mt'], ['mt'])).toEqual([])
  })
  it('does not read ordinary words as a company', () => {
    expect(untickedCompanies('Did sales grow this month?', ['mt'], all)).toEqual([])
    expect(untickedCompanies('Total for the Pupik group', ['mt'], all)).toEqual([])
  })
})

const provider: ProviderRow = { id: 'p', label: 'P', kind: 'openai_compatible', base_url: 'https://x.test/v1', key_secret_name: 'K', data_in_china: false, enabled: true }
const model: Candidate = { provider, model: { id: 1, provider_id: 'p', model: 'm', label: 'm', role: 'retrieval', enabled: true, is_default: true, price_in_per_m: 1, price_out_per_m: 2, max_tokens: 1000, options: {}, fallback_order: 1 } as ModelRow }

async function ask(question: string, companies: string[], history: ChatInput['history'] = []) {
  let system = '', modelCalls = 0
  const out = await runChat({
    question, history, deep: false, today: '2026-12-28', userName: 'R', access: { companies: all }, companies,
    candidates: role => (role === 'retrieval' ? [model] : []),
    rpc: async () => ({ data: null, error: null }),
    deps: { getKey: () => 'k', fetch: async (_u, init) => {
      modelCalls++
      system = JSON.parse(String(init.body)).messages[0].content
      return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'Monkeytime figures.' }, finish_reason: 'stop' }], usage: {} }) }
    } },
  })
  return { answer: out.answer, system, modelCalls }
}

describe('the answer', () => {
  it('is only the note, with no model call, when no ticked company is named', async () => {
    const r = await ask('How did Pupik stock change?', ['mt'], [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'Pupik figures.' }])
    expect(r.answer).toBe('Note: Pupik is not ticked, so I did not look it up. Tick Pupik and ask again.')
    expect(r.modelCalls).toBe(0)
  })
  it('says it in Hebrew for a Hebrew question', async () => {
    const r = await ask('מה המלאי של פופיק?', ['mt'])
    expect(r.answer).toBe('שימו לב: Pupik לא מסומנת, ולכן לא בדקתי אותה. סמנו את Pupik ושאלו שוב.')
  })
  it('opens with the note and still answers when a ticked company is named too', async () => {
    const r = await ask('Compare Pupik and Monkeytime stock', ['mt'])
    expect(r.answer).toBe('Note: Pupik is not ticked, so I did not look it up. This answer covers only Monkeytime. Tick Pupik and ask again.\n\nMonkeytime figures.')
    expect(r.system).toContain('NOT ticked: Pupik')
  })
  it('adds nothing when the company is ticked', async () => {
    expect((await ask('How did Pupik stock change?', ['pupik'])).answer).toBe('Monkeytime figures.')
  })
  it('tells the model not to disown earlier answers, only when there are some', async () => {
    const line = 'Never retract or disown an earlier answer'
    expect((await ask('and now?', ['mt'], [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'a' }])).system).toContain(line)
    expect((await ask('and now?', ['mt'])).system).not.toContain(line)
  })
})
