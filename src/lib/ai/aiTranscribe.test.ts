import { describe, expect, it } from 'vitest'
import { audioExt, billedSeconds, langCode, MAX_AUDIO_SECONDS, transcribeCost, transcribeWith, type VoiceCandidate } from '../../../supabase/functions/_shared/ai/transcribe'

describe('voice transcription helpers', () => {
  it('maps recording types to a file extension the speech service knows', () => {
    expect(audioExt('audio/mp4')).toBe('m4a')
    expect(audioExt('audio/webm;codecs=opus')).toBe('webm')
    expect(audioExt('audio/ogg')).toBe('ogg')
    expect(audioExt('')).toBe('webm')
  })
  it('only accepts Hebrew or English as language', () => {
    expect(langCode('he')).toBe('he')
    expect(langCode('fr')).toBe('en')
    expect(langCode(null)).toBe('en')
  })
  it('prefers the provider seconds, falls back to the browser, and caps the length', () => {
    expect(billedSeconds(12, 30)).toBe(12)
    expect(billedSeconds(undefined, '30')).toBe(30)
    expect(billedSeconds(undefined, 'abc')).toBe(0)
    expect(billedSeconds(9999, 1)).toBe(MAX_AUDIO_SECONDS)
  })
  it('prices audio by the minute from the model row', () => {
    expect(transcribeCost({ price_per_minute: 0.006 }, 60)).toBe(0.006)
    expect(transcribeCost({ price_per_minute: null }, 60)).toBe(0)
  })
})

const cand = (kind: 'openai_compatible' | 'gemini'): VoiceCandidate => ({
  provider: { id: 'p', label: 'P', kind, base_url: 'https://x.test/v1', key_secret_name: 'K', data_in_china: false, enabled: true },
  model: { id: 1, provider_id: 'p', model: 'm1', label: 'm1', role: 'voice', enabled: true, is_default: true, price_in_per_m: null, price_out_per_m: null, price_per_minute: 0.006, max_tokens: 1, options: {}, fallback_order: 1 },
})
const audio = { bytes: new Uint8Array([1, 2, 3]), mime: 'audio/mp4' }
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })

describe('transcribeWith', () => {
  it('OpenAI-style: posts the file to /audio/transcriptions and reads text and seconds', async () => {
    let seen = ''
    const r = await transcribeWith(cand('openai_compatible'), audio, 'he', 5, {
      fetch: (async (u: string) => { seen = u; return new Response(JSON.stringify({ text: ' שלום ', usage: { seconds: 7 } })) }) as unknown as typeof fetch,
      getKey: () => 'secret',
    })
    expect(seen).toBe('https://x.test/v1/audio/transcriptions')
    expect(r).toEqual({ text: 'שלום', seconds: 7 })
  })
  it('Gemini: sends the audio inline and reads the transcript', async () => {
    const r = await transcribeWith(cand('gemini'), audio, 'en', 4, {
      fetch: reply({ candidates: [{ content: { parts: [{ text: 'hello ' }, { text: 'there' }] } }] }) as unknown as typeof fetch,
      getKey: () => 'secret',
    })
    expect(r).toEqual({ text: 'hello there', seconds: 4 })
  })
  it('fails clearly when the key is missing or the service errors', async () => {
    await expect(transcribeWith(cand('openai_compatible'), audio, 'en', 1, { fetch: reply({}) as unknown as typeof fetch, getKey: () => undefined })).rejects.toThrow('not set')
    await expect(transcribeWith(cand('openai_compatible'), audio, 'en', 1, { fetch: reply({ error: { message: 'bad' } }, 400) as unknown as typeof fetch, getKey: () => 'k' })).rejects.toThrow('bad')
  })
})
