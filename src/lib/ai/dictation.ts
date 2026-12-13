import { useCallback, useEffect, useRef, useState } from 'react'

// Minimal typing for the browser's built-in speech recognition (not in the standard TS lib).
interface SpeechResultLike { 0: { transcript: string }; length: number }
interface SpeechEventLike { results: ArrayLike<SpeechResultLike> }
interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: SpeechEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionCtor = new () => RecognitionLike

const ctor = (): RecognitionCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const dictationSupported = (): boolean => typeof window !== 'undefined' && ctor() !== null

/** Language the browser should listen for, from the dashboard language. */
export const dictationLang = (locale: string): string => (locale === 'he' ? 'he-IL' : 'en-US')

/** Puts the spoken words after what was already typed, with exactly one space between. */
export function joinDictation(base: string, spoken: string): string {
  const s = spoken.trim()
  if (!s) return base
  if (!base || /\s$/.test(base)) return base + s
  return `${base} ${s}`
}

/**
 * Press-to-talk dictation using the browser's own speech recognition.
 * Nothing is sent to our servers; the words only land in the text box.
 */
export function useDictation(locale: string, getText: () => string, setText: (v: string) => void) {
  const [listening, setListening] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const rec = useRef<RecognitionLike | null>(null)

  const stop = useCallback(() => { rec.current?.stop() }, [])

  const start = useCallback(() => {
    const C = ctor()
    if (!C || rec.current) return
    setProblem(null)
    const r = new C()
    const base = getText()
    r.lang = dictationLang(locale)
    r.continuous = true
    r.interimResults = true
    r.onresult = e => {
      let spoken = ''
      for (let i = 0; i < e.results.length; i++) spoken += e.results[i][0].transcript
      setText(joinDictation(base, spoken))
    }
    r.onerror = e => { if (e.error !== 'aborted' && e.error !== 'no-speech') setProblem(e.error) }
    r.onend = () => { rec.current = null; setListening(false) }
    rec.current = r
    try { r.start(); setListening(true) } catch { rec.current = null; setProblem('start-failed') }
  }, [locale, getText, setText])

  // leaving the page must release the microphone
  useEffect(() => () => { rec.current?.abort() }, [])

  return { listening, problem, start, stop, supported: dictationSupported() }
}
