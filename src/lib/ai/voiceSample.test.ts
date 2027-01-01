import { describe, expect, it } from 'vitest'
import { SPEECH_VOICES, voiceSample, type SpeechCandidate } from '../../../supabase/functions/_shared/ai/speech.ts'

const cand: SpeechCandidate = {
  provider: { id: 'openai', label: 'OpenAI', kind: 'openai_compatible', base_url: 'https://x.test/v1', key_secret_name: 'K', data_in_china: false, enabled: true },
  model: { id: 9, provider_id: 'openai', model: 'gpt-4o-mini-tts', label: 'tts', role: 'speech', enabled: true, is_default: true, price_in_per_m: null, price_out_per_m: null, price_per_minute: 0.015, max_tokens: 1, options: { voice: 'coral' }, fallback_order: 1 },
}
const recorder = () => {
  const sent: Record<string, unknown>[] = []
  return { sent, deps: { getKey: () => 'k', fetch: async (_u: unknown, i?: RequestInit) => { sent.push(JSON.parse(String(i?.body))); return new Response(new Uint8Array([1])) } } }
}

describe('voice sample for the settings screen', () => {
  it('speaks a fixed sentence in the chosen voice, not the saved one', async () => {
    const he = recorder(), en = recorder()
    await voiceSample(cand, 'onyx', 'he', he.deps)
    await voiceSample(cand, 'onyx', 'en', en.deps)
    expect(he.sent[0].voice).toBe('onyx')
    expect(String(he.sent[0].input)).toMatch(/[א-ת]/)
    expect(en.sent[0].voice).toBe('onyx')
    expect(String(en.sent[0].input)).not.toMatch(/[א-ת]/)
    expect(cand.model.options).toEqual({ voice: 'coral' })
  })
  it('refuses a voice that is not on the list, without calling the provider', async () => {
    const r = recorder()
    await expect(voiceSample(cand, 'robot', 'en', r.deps)).rejects.toThrow('Unknown voice')
    expect(r.sent).toHaveLength(0)
  })
  it('lists the default voice', () => expect(SPEECH_VOICES).toContain('coral'))
})
