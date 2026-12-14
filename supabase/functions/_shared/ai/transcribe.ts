// Voice input: speech-to-text through whichever 'voice' model is switched on in the AI settings.
// Pure TypeScript (fetch/FormData/File only) so the web app's tests can import it.
import { AiError, type ModelRow, type ProviderRow } from './types.ts'

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024
export const MAX_AUDIO_SECONDS = 180

export interface VoiceCandidate { provider: ProviderRow; model: ModelRow }
export interface VoiceDeps { fetch: typeof fetch; getKey: (secretName: string) => string | undefined; timeoutMs?: number }
export interface VoiceResult { text: string; seconds: number }

/** Language hint for the speech model: Hebrew or English only. */
export const langCode = (l: unknown): 'he' | 'en' => (l === 'he' ? 'he' : 'en')

/** File extension the speech service recognises, from the recording's mime type (iPhone records mp4/aac, others webm/opus). */
export function audioExt(mime: string): string {
  const m = mime.toLowerCase()
  if (m.includes('mp4') || m.includes('aac') || m.includes('m4a')) return 'm4a'
  if (m.includes('ogg')) return 'ogg'
  if (m.includes('wav')) return 'wav'
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3'
  return 'webm'
}

/** Seconds of audio: what the service reported, else what the browser said, kept inside sane bounds. */
export function billedSeconds(reported: unknown, fromClient: unknown): number {
  const pick = [reported, fromClient].map(Number).find(n => Number.isFinite(n) && n > 0) ?? 0
  return Math.min(Math.max(pick, 0), MAX_AUDIO_SECONDS)
}

export const transcribeCost = (m: Pick<ModelRow, 'price_per_minute'>, seconds: number): number =>
  Math.round((seconds / 60) * Number(m.price_per_minute ?? 0) * 1e6) / 1e6

const toBase64 = (b: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}

/** One transcription with one voice model. The request shape depends on the provider kind; the recording is never stored. */
export async function transcribeWith(c: VoiceCandidate, audio: { bytes: Uint8Array; mime: string }, lang: 'he' | 'en', clientSeconds: unknown, deps: VoiceDeps): Promise<VoiceResult> {
  const key = deps.getKey(c.provider.key_secret_name)
  if (!key) throw new AiError(`The API key secret ${c.provider.key_secret_name} is not set`, null, true)
  const base = c.provider.base_url.replace(/\/$/, '')
  const signal = AbortSignal.timeout(deps.timeoutMs ?? 60_000)
  if (c.provider.kind === 'openai_compatible') {
    const form = new FormData()
    form.append('file', new File([audio.bytes], `voice.${audioExt(audio.mime)}`, { type: audio.mime }))
    form.append('model', c.model.model)
    form.append('language', lang)
    form.append('response_format', 'json')
    const res = await deps.fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal })
    const j = await res.json().catch(() => ({})) as { text?: string; usage?: { seconds?: number }; error?: { message?: string } }
    if (!res.ok) throw new AiError(`${c.provider.label}: ${j.error?.message ?? res.status}`, res.status, res.status >= 500 || res.status === 429)
    return { text: (j.text ?? '').trim(), seconds: billedSeconds(j.usage?.seconds, clientSeconds) }
  }
  if (c.provider.kind === 'gemini') {
    const prompt = `Transcribe this recording exactly as spoken, in ${lang === 'he' ? 'Hebrew' : 'English'}. Reply with the transcript only.`
    const res = await deps.fetch(`${base}/models/${encodeURIComponent(c.model.model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, signal,
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: audio.mime.split(';')[0], data: toBase64(audio.bytes) } }] }] }),
    })
    const j = await res.json().catch(() => ({})) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; error?: { message?: string } }
    if (!res.ok) throw new AiError(`${c.provider.label}: ${j.error?.message ?? res.status}`, res.status, res.status >= 500 || res.status === 429)
    const text = (j.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('').trim()
    return { text, seconds: billedSeconds(undefined, clientSeconds) }
  }
  throw new AiError(`${c.provider.label} cannot be used for voice input yet`, null, false)
}
