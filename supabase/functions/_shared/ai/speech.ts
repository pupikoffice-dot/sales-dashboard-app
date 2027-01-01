// Talk mode: spoken answers (text-to-speech) through whichever 'speech' model is switched on in the AI settings.
// Pure TypeScript (fetch only) so the web app's tests can import it.
import { AiError, type ModelRow, type ProviderRow } from './types.ts'

export const MAX_SPOKEN_CHARS = 1500

export interface SpeechCandidate { provider: ProviderRow; model: ModelRow }
export interface SpeechDeps { fetch: typeof fetch; getKey: (secretName: string) => string | undefined; timeoutMs?: number }
export interface SpeechResult { bytes: Uint8Array; mime: string; seconds: number }

/** Markdown answer -> plain text to read aloud: no tables, symbols or links; cut at a sentence end if too long. */
export function speakable(md: string, maxChars = MAX_SPOKEN_CHARS): string {
  const lines = md.replace(/\r/g, '').split('\n')
    .filter(l => !/^\s*\|?\s*:?-{2,}/.test(l))                       // table divider rows
    .map(l => l.trim().startsWith('|') ? l.split('|').map(c => c.trim()).filter(Boolean).join(', ') : l)
    .map(l => l.replace(/^\s*#{1,6}\s*/, '').replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''))
  let s = lines.join('\n')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\n{2,}/g, '\n').replace(/[ \t]+/g, ' ').trim()
  if (s.length > maxChars) {
    const cut = s.slice(0, maxChars)
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.lastIndexOf('? '), cut.lastIndexOf('\n'))
    s = (end > maxChars * 0.5 ? cut.slice(0, end + 1) : cut).trim()
  }
  return s
}

/** Rough length of the speech: about 14 characters a second in Hebrew and English. Used for the cost estimate only. */
export const speechSeconds = (text: string): number => Math.round((text.length / 14) * 10) / 10

export const speechCost = (m: Pick<ModelRow, 'price_per_minute'>, seconds: number): number =>
  Math.round((seconds / 60) * Number(m.price_per_minute ?? 0) * 1e6) / 1e6

/** One spoken answer with one speech model. Returns mp3 audio. */
export async function speakWith(c: SpeechCandidate, text: string, lang: 'he' | 'en', deps: SpeechDeps): Promise<SpeechResult> {
  const key = deps.getKey(c.provider.key_secret_name)
  if (!key) throw new AiError(`The API key secret ${c.provider.key_secret_name} is not set`, null, true)
  if (c.provider.kind !== 'openai_compatible') throw new AiError(`${c.provider.label} cannot be used for spoken answers yet`, null, false)
  const base = c.provider.base_url.replace(/\/$/, '')
  const opts = (c.model.options ?? {}) as { voice?: string }
  const body: Record<string, unknown> = { model: c.model.model, input: text, voice: opts.voice || 'coral', response_format: 'mp3' }
  // Only the newer GPT-4o speech models take speaking instructions; older ones reject the field.
  if (/gpt-4o/i.test(c.model.model)) {
    body.instructions = lang === 'he'
      ? 'Speak natural Israeli Hebrew, clearly and at a brisk pace, like a helpful colleague on the phone.'
      : 'Speak clearly and at a brisk pace, like a helpful colleague on the phone.'
  }
  const res = await deps.fetch(`${base}/audio/speech`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(deps.timeoutMs ?? 30_000),
  })
  if (!res.ok) {
    const j = await res.json().catch(() => ({})) as { error?: { message?: string } }
    throw new AiError(`${c.provider.label}: ${j.error?.message ?? res.status}`, res.status, res.status >= 500 || res.status === 429)
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), mime: 'audio/mpeg', seconds: speechSeconds(text) }
}

/** Voices the OpenAI speech models offer. Older models (tts-1) lack a few; the provider's error is then shown. */
export const SPEECH_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'] as const

const SAMPLE_TEXT = {
  he: 'שלום, אני העוזר שלכם. כך אני נשמע כשאני עונה על שאלה על המכירות החודש.',
  en: 'Hello, I am your assistant. This is how I sound when I answer a question about this month’s sales.',
}

/** A short fixed sentence in the chosen voice, for the "listen" button in the AI settings. */
export async function voiceSample(c: SpeechCandidate, voice: string, lang: 'he' | 'en', deps: SpeechDeps): Promise<SpeechResult> {
  if (!(SPEECH_VOICES as readonly string[]).includes(voice)) throw new AiError(`Unknown voice: ${voice}`, null, false)
  const model = { ...c.model, options: { ...(c.model.options ?? {}), voice } }
  return speakWith({ provider: c.provider, model }, SAMPLE_TEXT[lang], lang, deps)
}

export const toBase64 = (b: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
