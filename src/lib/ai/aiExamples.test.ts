import { describe, expect, it } from 'vitest'
import { exampleLines, pickExamples, similarity, words } from '../../../supabase/functions/_shared/ai/examples.ts'
import { buildSystem } from '../../../supabase/functions/_shared/ai/chat.ts'

const ex = [
  { question: 'Which clients stopped buying?', note: 'Use the digest, kind lapsed_clients.', tools: ['digests'] },
  { question: 'מה אוזל במלאי ודורש הזמנה', note: '', tools: ['digests'] },
  { question: 'Price of VTHH-1 for client 55', note: '', tools: ['last_prices'] },
]

describe('approved examples', () => {
  it('splits English and Hebrew words and ignores punctuation', () => {
    expect([...words('Which clients, stopped buying?')]).toEqual(['which', 'clients', 'stopped', 'buying'])
    expect(words('מה אוזל במלאי').has('אוזל')).toBe(true)
  })
  it('scores by how much of the example is in the question', () => {
    expect(similarity('which clients stopped buying this year', ex[0].question)).toBe(1)
    expect(similarity('top brands', ex[0].question)).toBe(0)
  })
  it('picks only similar examples, best first, at most n', () => {
    expect(pickExamples('Which clients stopped buying in 2026?', ex).map(e => e.tools[0])).toEqual(['digests'])
    expect(pickExamples('what is the weather', ex)).toEqual([])
    expect(pickExamples('מה אוזל במלאי ודורש הזמנה דחוף', ex)).toHaveLength(1)
    expect(pickExamples('which clients stopped buying price of vthh-1 for client 55', ex, 1)).toHaveLength(1)
  })
  it('a short question still matches a long example, but one shared word never does', () => {
    const long = { question: 'Which clients stopped buying? Show the top 3 per company.', note: '', tools: ['digests'] }
    expect(pickExamples('which clients stopped buying?', [long])).toHaveLength(1)
    expect(pickExamples('clients', [long])).toEqual([])
    expect(pickExamples('Which clients stopped buying? Show the top 5 per company.', [long])).toHaveLength(1)
  })
  it('lists each tool once', () => {
    const l = exampleLines([{ question: 'q one', note: '', tools: ['digests', 'digests'] }])
    expect(l[0]).toContain('tools: digests ->'.slice(0, 13))
    expect(l[0]).not.toContain('digests, digests')
  })
  it('turns them into short instruction lines without any answer data', () => {
    const l = exampleLines(ex.slice(0, 1))
    expect(l[0]).toContain('Which clients stopped buying?')
    expect(l[0]).toContain('tools: digests')
    expect(l[0]).toContain('lapsed_clients')
  })
  it('caps the total length', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ question: `question number ${i} with some words`, note: 'n'.repeat(50), tools: ['digests'] }))
    expect(exampleLines(many, 1000).join('').length).toBeLessThanOrEqual(1100)
  })
  it('appears in the instructions only when there are examples, and says they hold no figures', () => {
    const base = { today: '2026-12-13', userName: 'Roy', access: {} }
    expect(buildSystem(base)).not.toContain('APPROVED EXAMPLES')
    const s = buildSystem({ ...base, examples: ex.slice(0, 1) })
    expect(s).toContain('APPROVED EXAMPLES')
    expect(s).toContain('no figures')
  })
})
