import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { joinDictation } from './dictation'

const MAX_SECONDS = 170

export const recordingSupported = (): boolean =>
  typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

const pickMime = (): string | undefined =>
  ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find(m => MediaRecorder.isTypeSupported(m))

const fnError = async (error: unknown): Promise<Error> => {
  const ctx = (error as { context?: Response }).context
  if (ctx && typeof ctx.json === 'function') {
    try { const j = await ctx.json(); if (j?.error) return new Error(String(j.error)) } catch { /* fall through */ }
  }
  return error instanceof Error ? error : new Error(String(error))
}

/** Is server-side voice (OpenAI speech-to-text) switched on in the AI settings? */
export async function fetchVoiceEnabled(): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke('ai-transcribe', { body: { ping: true } })
  if (error) return false
  return (data as { enabled?: boolean } | null)?.enabled === true
}

async function transcribe(blob: Blob, lang: string, seconds: number): Promise<string> {
  const form = new FormData()
  form.append('audio', blob, 'voice')
  form.append('lang', lang)
  form.append('seconds', String(Math.round(seconds)))
  const { data, error } = await supabase.functions.invoke('ai-transcribe', { body: form })
  if (error) throw await fnError(error)
  return String((data as { text?: string } | null)?.text ?? '')
}

/** Record with the microphone, send the recording to the server for transcription, put the words in the text box. */
export function useServerVoice(locale: string, getText: () => string, setText: (v: string) => void) {
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const rec = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const startedAt = useRef(0)
  const cancelled = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const release = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    stream.current?.getTracks().forEach(t => t.stop())
    stream.current = null
  }, [])

  const start = useCallback(async () => {
    if (rec.current || busy) return
    setProblem(null)
    cancelled.current = false
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = s
      const mime = pickMime()
      const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined)
      chunks.current = []
      r.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data) }
      r.onstop = () => {
        const type = r.mimeType || mime || 'audio/webm'
        const seconds = (Date.now() - startedAt.current) / 1000
        release()
        rec.current = null
        setRecording(false)
        if (cancelled.current || !chunks.current.length) return
        const base = getText()
        setBusy(true)
        transcribe(new Blob(chunks.current, { type }), locale === 'he' ? 'he' : 'en', seconds)
          .then(words => { if (!cancelled.current) setText(joinDictation(getText() || base, words)) })
          .catch(e => setProblem(e instanceof Error ? e.message : String(e)))
          .finally(() => setBusy(false))
      }
      rec.current = r
      startedAt.current = Date.now()
      r.start()
      setRecording(true)
      timer.current = setTimeout(() => r.state === 'recording' && r.stop(), MAX_SECONDS * 1000)
    } catch (e) {
      release()
      setProblem(e instanceof DOMException && e.name === 'NotAllowedError' ? 'not-allowed' : 'start-failed')
    }
  }, [busy, locale, getText, setText, release])

  const stop = useCallback(() => { if (rec.current?.state === 'recording') rec.current.stop() }, [])
  /** Drop the recording (or a transcript still on its way) — used when the message is sent. */
  const cancel = useCallback(() => {
    cancelled.current = true
    if (rec.current?.state === 'recording') rec.current.stop()
    release()
  }, [release])

  useEffect(() => () => { cancelled.current = true; if (rec.current?.state === 'recording') rec.current.stop(); release() }, [release])

  return { recording, busy, problem, start, stop, cancel }
}
