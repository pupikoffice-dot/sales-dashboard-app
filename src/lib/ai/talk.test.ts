import { describe, expect, it } from 'vitest'
import { isStopPhrase, VAD, vadInit, vadStep, type VadState } from './talk'
import { buildSystem, SPOKEN_LINE } from '../../../supabase/functions/_shared/ai/chat.ts'
import { speakable, speakWith, speechCost, speechSeconds, type SpeechCandidate } from '../../../supabase/functions/_shared/ai/speech.ts'

/** Feed a level for a stretch of time in 50 ms steps, like the page does. */
const feed = (s: VadState, level: number, fromMs: number, toMs: number): VadState => {
  for (let t = fromMs; t < toMs; t += 50) s = vadStep(s, level, t)
  return s
}

describe('talk mode: silence detection', () => {
  it('learns the background, then hears speech, then ends after a pause', () => {
    let s = feed(vadInit(0), 0.01, 0, 400)                 // quiet car
    expect(s.phase).toBe('waiting')
    s = feed(s, 0.1, 400, 1400)                            // talking
    expect(s.phase).toBe('speech')
    s = feed(s, 0.01, 1400, 1400 + VAD.endSilenceMs - 100) // short pause between words
    expect(s.phase).toBe('speech')
    s = feed(s, 0.01, 2600, 3200)
    expect(s.phase).toBe('done')
  })
  it('ignores a short bump', () => {
    let s = feed(vadInit(0), 0.01, 0, 400)
    s = feed(s, 0.2, 400, 500)                             // 100 ms knock
    s = feed(s, 0.01, 500, 3000)
    expect(s.phase).toBe('waiting')
  })
  it('needs speech to be clearly louder than road noise', () => {
    let s = feed(vadInit(0), 0.05, 0, 400)                 // loud road noise
    s = feed(s, 0.08, 400, 2000)                           // a bit louder, not speech
    expect(s.phase).toBe('waiting')
    s = feed(s, 0.3, 2000, 2600)
    expect(s.phase).toBe('speech')
  })
  it('gives up when nobody speaks', () => {
    const s = feed(vadInit(0), 0.01, 0, VAD.noSpeechMs + 100)
    expect(s.phase).toBe('timeout')
  })
  it('cuts a question that goes on too long', () => {
    let s = feed(vadInit(0), 0.01, 0, 400)
    s = feed(s, 0.2, 400, 400 + VAD.maxUtteranceMs + 500)
    expect(s.phase).toBe('done')
  })
})

describe('talk mode: stop words', () => {
  it('ends on stop words in Hebrew and English, only when said alone', () => {
    for (const w of ['Stop.', 'stop', 'עצור', 'עצור!', 'די', 'תודה, ביי', 'Bye']) expect(isStopPhrase(w)).toBe(true)
    for (const w of ['stop sales for client 30012', 'עצור את ההזמנה של שילב', 'כמה מכרנו השנה', '']) expect(isStopPhrase(w)).toBe(false)
  })
})

describe('talk mode: spoken answers', () => {
  it('asks the model for a short spoken answer only in talk mode', () => {
    const base = { today: '2026-12-14', userName: 'Roy', access: {} }
    expect(buildSystem(base)).not.toContain('TALK MODE')
    expect(buildSystem({ ...base, spoken: true })).toContain(SPOKEN_LINE)
  })
  it('turns a markdown answer into plain speech', () => {
    const md = '## Sales\n**Total:** 48,000 ₪\n\n| Client | Amount |\n|---|---|\n| Shilav | 30,000 |\n- one\n- two [link](http://x)'
    const s = speakable(md)
    expect(s).not.toMatch(/[|*#[\]]/)
    expect(s).toContain('Shilav, 30,000')
    expect(s).toContain('two link')
  })
  it('cuts a long answer at a sentence end', () => {
    const s = speakable('First sentence here. '.repeat(200), 300)
    expect(s.length).toBeLessThanOrEqual(300)
    expect(s.endsWith('.')).toBe(true)
  })
  it('estimates speech length and cost', () => {
    expect(speechSeconds('x'.repeat(140))).toBe(10)
    expect(speechCost({ price_per_minute: 0.015 }, 60)).toBe(0.015)
  })
})

const cand = (model: string, kind: 'openai_compatible' | 'gemini' = 'openai_compatible'): SpeechCandidate => ({
  provider: { id: 'openai', label: 'OpenAI', kind, base_url: 'https://x.test/v1/', key_secret_name: 'K', data_in_china: false, enabled: true },
  model: { id: 9, provider_id: 'openai', model, label: model, role: 'speech', enabled: true, is_default: true, price_in_per_m: null, price_out_per_m: null, price_per_minute: 0.015, max_tokens: 1, options: { voice: 'nova' }, fallback_order: 1 },
})

describe('talk mode: speech request', () => {
  it('sends text, voice and Hebrew instructions to the speech endpoint and returns mp3 bytes', async () => {
    let url = '', body: Record<string, unknown> = {}, auth = ''
    const r = await speakWith(cand('gpt-4o-mini-tts'), 'שלום', 'he', {
      getKey: () => 'sk-test',
      fetch: async (u, i) => { url = String(u); body = JSON.parse(String(i?.body)); auth = String((i?.headers as Record<string, string>).Authorization); return new Response(new Uint8Array([7, 8])) },
    })
    expect(url).toBe('https://x.test/v1/audio/speech')
    expect(auth).toBe('Bearer sk-test')
    expect(body).toMatchObject({ model: 'gpt-4o-mini-tts', input: 'שלום', voice: 'nova', response_format: 'mp3' })
    expect(String(body.instructions)).toContain('Hebrew')
    expect([...r.bytes]).toEqual([7, 8])
    expect(r.mime).toBe('audio/mpeg')
  })
  it('does not send instructions to older speech models', async () => {
    let body: Record<string, unknown> = {}
    await speakWith(cand('tts-1'), 'hi', 'en', { getKey: () => 'k', fetch: async (_u, i) => { body = JSON.parse(String(i?.body)); return new Response(new Uint8Array([1])) } })
    expect(body.instructions).toBeUndefined()
  })
  it('reports provider errors and refuses providers it cannot speak with', async () => {
    await expect(speakWith(cand('gpt-4o-mini-tts'), 'hi', 'en', { getKey: () => 'k', fetch: async () => new Response(JSON.stringify({ error: { message: 'bad voice' } }), { status: 400 }) }))
      .rejects.toThrow('bad voice')
    await expect(speakWith(cand('m', 'gemini'), 'hi', 'en', { getKey: () => 'k', fetch: async () => new Response('') })).rejects.toThrow('cannot be used')
    await expect(speakWith(cand('m'), 'hi', 'en', { getKey: () => undefined, fetch: async () => new Response('') })).rejects.toThrow('not set')
  })
})
