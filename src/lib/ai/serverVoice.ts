import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { joinDictation } from './dictation'

const MAX_SECONDS = 170
/** After a tap-to-talk recording the microphone stays open this long, so the next tap starts at once (iPhone asks again otherwise). */
const MIC_IDLE_MS = 2 * 60_000

export const recordingSupported = (): boolean =>
  typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

export const pickMime = (): string | undefined =>
  ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find(m => MediaRecorder.isTypeSupported(m))

const fnError = async (error: unknown): Promise<Error> => {
  const ctx = (error as { context?: Response }).context
  if (ctx && typeof ctx.json === 'function') {
    try { const j = await ctx.json(); if (j?.error) return new Error(String(j.error)) } catch { /* fall through */ }
  }
  return error instanceof Error ? error : new Error(String(error))
}

// ---- one shared microphone for the page: opened once, kept while in use, closed when idle or when the page is hidden ----
let micStream: MediaStream | null = null
let micHolds = 0
let micTimer: ReturnType<typeof setTimeout> | null = null
const live = (s: MediaStream | null): s is MediaStream => !!s && s.getAudioTracks().some(t => t.readyState === 'live')

export function releaseMic(): void {
  if (micTimer) { clearTimeout(micTimer); micTimer = null }
  micStream?.getTracks().forEach(t => t.stop())
  micStream = null
  micHolds = 0
}
/** Open the microphone (or reuse the open one). Every call must be paired with dropMic(). */
export async function holdMic(): Promise<MediaStream> {
  if (micTimer) { clearTimeout(micTimer); micTimer = null }
  if (!live(micStream)) {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    micHolds = 0
  }
  micHolds++
  return micStream
}
/** Done with the microphone for now; it closes after a short idle time unless someone takes it again. */
export function dropMic(idleMs = MIC_IDLE_MS): void {
  micHolds = Math.max(0, micHolds - 1)
  if (micHolds > 0) return
  if (micTimer) clearTimeout(micTimer)
  micTimer = setTimeout(releaseMic, idleMs)
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') releaseMic() })
}

/** What is switched on in the AI settings: server speech-to-text (voice) and spoken answers (speech). */
export async function fetchVoiceStatus(): Promise<{ enabled: boolean; speech: boolean }> {
  const { data, error } = await supabase.functions.invoke('ai-transcribe', { body: { ping: true } })
  if (error) return { enabled: false, speech: false }
  const d = data as { enabled?: boolean; speech?: boolean } | null
  return { enabled: d?.enabled === true, speech: d?.speech === true }
}
/** Wake the speech-to-text function while the user is still talking, so it is ready when the recording arrives. */
export function warmUp(): void { void supabase.functions.invoke('ai-transcribe', { body: { ping: true } }).catch(() => undefined) }

export async function transcribeAudio(blob: Blob, lang: 'he' | 'en', seconds: number): Promise<string> {
  const form = new FormData()
  form.append('audio', blob, 'voice')
  form.append('lang', lang)
  form.append('seconds', String(Math.round(seconds)))
  const t0 = performance.now()
  const { data, error } = await supabase.functions.invoke('ai-transcribe', { body: form })
  if (error) throw await fnError(error)
  const d = data as { text?: string; ms?: number } | null
  if (import.meta.env.DEV) console.info(`[voice] ${Math.round(performance.now() - t0)} ms round trip, ${d?.ms ?? '?'} ms at the provider`)
  return String(d?.text ?? '')
}

/** Record with the microphone, send the recording to the server for transcription, put the words in the text box. */
export function useServerVoice(locale: string, getText: () => string, setText: (v: string) => void) {
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const rec = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const startedAt = useRef(0)
  const cancelled = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const start = useCallback(async () => {
    if (rec.current || busy) return
    setProblem(null)
    cancelled.current = false
    let s: MediaStream
    try { s = await holdMic() } catch (e) {
      setProblem(e instanceof DOMException && e.name === 'NotAllowedError' ? 'not-allowed' : 'start-failed')
      return
    }
    try {
      warmUp()
      const mime = pickMime()
      const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined)
      chunks.current = []
      r.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data) }
      r.onstop = () => {
        if (timer.current) { clearTimeout(timer.current); timer.current = null }
        const type = r.mimeType || mime || 'audio/webm'
        const seconds = (Date.now() - startedAt.current) / 1000
        dropMic()
        rec.current = null
        setRecording(false)
        if (cancelled.current || !chunks.current.length) return
        const base = getText()
        setBusy(true)
        transcribeAudio(new Blob(chunks.current, { type }), locale === 'he' ? 'he' : 'en', seconds)
          .then(words => { if (!cancelled.current) setText(joinDictation(getText() || base, words)) })
          .catch(e => setProblem(e instanceof Error ? e.message : String(e)))
          .finally(() => setBusy(false))
      }
      rec.current = r
      startedAt.current = Date.now()
      r.start()
      setRecording(true)
      timer.current = setTimeout(() => r.state === 'recording' && r.stop(), MAX_SECONDS * 1000)
    } catch {
      dropMic()
      setProblem('start-failed')
    }
  }, [busy, locale, getText, setText])

  const stop = useCallback(() => { if (rec.current?.state === 'recording') rec.current.stop() }, [])
  /** Drop the recording (or a transcript still on its way) — used when the message is sent. */
  const cancel = useCallback(() => {
    cancelled.current = true
    if (rec.current?.state === 'recording') rec.current.stop()
  }, [])

  useEffect(() => () => { cancelled.current = true; if (rec.current?.state === 'recording') rec.current.stop(); releaseMic() }, [])

  return { recording, busy, problem, start, stop, cancel }
}
