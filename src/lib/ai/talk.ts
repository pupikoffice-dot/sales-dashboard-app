// Talk mode: a hands-free conversation for agents on the road.
// One tap starts it; then it listens, notices when the user stops talking, sends the question, reads the answer aloud and
// listens again, until the user taps Stop, says "stop" / "עצור", or says nothing for a while.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { TalkReply } from '../aiChatApi'
import { dropMic, holdMic, pickMime, transcribeAudio, warmUp } from './serverVoice'

// ---------------------------------------------------------------- pure parts (tested)

/** Silence detection settings. Levels are RMS of the microphone signal (0..1). */
export const VAD = {
  calibrateMs: 300,       // measure the background noise first (car, street)
  minLevel: 0.012,        // never treat anything quieter than this as speech
  factor: 2.5,            // speech = this many times louder than the background
  minSpeechMs: 250,       // a cough or a bump shorter than this is not speech
  endSilenceMs: 1300,     // this much quiet after speech = the user finished
  maxUtteranceMs: 45_000, // one question at most this long
  noSpeechMs: 20_000,     // nobody spoke for this long = leave talk mode (saves battery and cost)
}
export type VadPhase = 'calibrate' | 'waiting' | 'speech' | 'done' | 'timeout'
export interface VadState { phase: VadPhase; t0: number; noise: number; loudSince: number; speechStart: number; lastVoice: number }

export const vadInit = (now: number): VadState => ({ phase: 'calibrate', t0: now, noise: 0, loudSince: 0, speechStart: 0, lastVoice: 0 })
export const vadThreshold = (s: VadState, cfg = VAD): number => Math.max(cfg.minLevel, s.noise * cfg.factor)

/** One step of silence detection: the new state after hearing level `rms` at time `now` (ms). */
export function vadStep(s: VadState, rms: number, now: number, cfg = VAD): VadState {
  if (s.phase === 'done' || s.phase === 'timeout') return s
  if (s.phase === 'calibrate') {
    const noise = s.noise === 0 ? rms : s.noise * 0.8 + rms * 0.2
    return now - s.t0 >= cfg.calibrateMs ? { ...s, noise, phase: 'waiting' } : { ...s, noise }
  }
  const loud = rms > vadThreshold(s, cfg)
  if (s.phase === 'waiting') {
    if (loud) {
      const loudSince = s.loudSince || now
      return now - loudSince >= cfg.minSpeechMs
        ? { ...s, phase: 'speech', loudSince, speechStart: loudSince, lastVoice: now }
        : { ...s, loudSince }
    }
    if (now - s.t0 >= cfg.noSpeechMs) return { ...s, phase: 'timeout' }
    return { ...s, loudSince: 0, noise: s.noise * 0.95 + rms * 0.05 }   // background slowly follows the road noise
  }
  // speech
  const lastVoice = loud ? now : s.lastVoice
  if (now - lastVoice >= cfg.endSilenceMs || now - s.speechStart >= cfg.maxUtteranceMs) return { ...s, lastVoice, phase: 'done' }
  return { ...s, lastVoice }
}

const STOP_PHRASES = new Set([
  'stop', 'stop talking', 'stop listening', 'end', 'bye', 'goodbye', 'thank you bye', 'thanks bye',
  'עצור', 'עצרי', 'תעצור', 'תעצרי', 'די', 'די תודה', 'סיים', 'סיימי', 'סיום', 'תפסיק', 'תפסיקי', 'ביי', 'תודה ביי', 'להתראות',
])
/** Is what the user said only a request to end the conversation? */
export function isStopPhrase(text: string): boolean {
  const n = text.toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
  return STOP_PHRASES.has(n)
}

// ---------------------------------------------------------------- the hook

export type TalkStatus = 'off' | 'listening' | 'hearing' | 'thinking' | 'speaking'
export interface TalkAnswer extends TalkReply { text: string }

const b64ToBuffer = (b64: string): ArrayBuffer => {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out.buffer
}

export const talkSupported = (): boolean =>
  typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  && typeof (window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext) !== 'undefined'

/**
 * ask(question) sends the question (the page shows it in the chat) and returns the answer.
 * lang is the language the user speaks (for speech-to-text and the phone's fallback voice).
 */
export function useTalkMode(lang: 'he' | 'en', ask: (q: string) => Promise<TalkAnswer>) {
  const [status, setStatus] = useState<TalkStatus>('off')
  const [problem, setProblem] = useState<string | null>(null)
  const [heard, setHeard] = useState('')
  const active = useRef(false)
  const ctx = useRef<AudioContext | null>(null)
  const wake = useRef<WakeLockSentinel | null>(null)
  const abortListen = useRef<(() => void) | null>(null)
  const playing = useRef<AudioBufferSourceNode | null>(null)
  const tick = useRef<ReturnType<typeof setInterval> | null>(null)
  const askRef = useRef(ask)
  askRef.current = ask

  const tone = useCallback((freq: number, ms: number, delay = 0, gain = 0.08) => {
    const c = ctx.current
    if (!c) return
    const o = c.createOscillator(), g = c.createGain()
    o.frequency.value = freq
    const t = c.currentTime + delay / 1000
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(gain, t + 0.01)
    g.gain.linearRampToValueAtTime(0, t + ms / 1000)
    o.connect(g).connect(c.destination)
    o.start(t); o.stop(t + ms / 1000 + 0.02)
  }, [])
  const ticks = useCallback((on: boolean) => {
    if (tick.current) { clearInterval(tick.current); tick.current = null }
    if (on) tick.current = setInterval(() => tone(520, 70, 0, 0.04), 1500)
  }, [tone])

  /**
   * Record one question: stops when the user goes quiet. null = stopped, 'timeout' = nobody spoke, 'silent-mic' = the
   * microphone gives no sound at all. While waiting, the recording restarts every few seconds, so only a little silence
   * before the question is sent (speech-to-text models can invent words from long silence).
   */
  const listenOnce = useCallback((stream: MediaStream): Promise<{ blob: Blob; seconds: number } | 'timeout' | 'silent-mic' | null> => new Promise(resolve => {
    const c = ctx.current!
    const src = c.createMediaStreamSource(stream)
    const an = c.createAnalyser()
    an.fftSize = 1024
    src.connect(an)
    const buf = new Float32Array(an.fftSize)
    const mime = pickMime()
    const t0 = performance.now()
    let st = vadInit(t0)
    let peak = 0
    let result: 'speech' | 'timeout' | 'silent-mic' | 'abort' = 'abort'
    let rec: MediaRecorder, chunks: Blob[], recStart = 0
    const record = () => {
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      const mine: Blob[] = []
      r.ondataavailable = e => { if (e.data.size) mine.push(e.data) }
      rec = r; chunks = mine; recStart = performance.now()
      r.start()
    }
    const done = () => {
      if (result === 'speech' && chunks.length) resolve({ blob: new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }), seconds: (st.lastVoice - st.speechStart) / 1000 + 0.5 })
      else resolve(result === 'speech' || result === 'abort' ? null : result)
    }
    const finish = (r: typeof result) => {
      result = r
      clearInterval(poll)
      abortListen.current = null
      src.disconnect()
      rec.onstop = done
      if (rec.state === 'recording') rec.stop(); else done()
    }
    const poll = setInterval(() => {
      an.getFloatTimeDomainData(buf)
      let sum = 0
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
      const level = Math.sqrt(sum / buf.length), now = performance.now()
      peak = Math.max(peak, level)
      const before = st.phase
      st = vadStep(st, level, now)
      if (before !== 'speech' && st.phase === 'speech') { setStatus('hearing'); warmUp() }
      if (st.phase === 'done') finish('speech')
      else if (st.phase === 'timeout') finish('timeout')
      else if (peak === 0 && now - t0 > 2500) finish('silent-mic')
      else if (st.phase === 'waiting' && st.loudSince === 0 && now - recStart > 4000) {
        const old = rec
        old.onstop = null
        old.stop()      // drop this stretch of silence and start a fresh recording
        record()
      }
    }, 50)
    abortListen.current = () => finish('abort')
    record()
  }), [])

  const play = useCallback(async (a: TalkAnswer) => {
    const c = ctx.current
    if (c && c.state !== 'running') await c.resume().catch(() => undefined)
    if (a.audio && c) {
      try {
        const audio = await c.decodeAudioData(b64ToBuffer(a.audio))
        await new Promise<void>(res => {
          const s = c.createBufferSource()
          s.buffer = audio
          s.connect(c.destination)
          s.onended = () => { playing.current = null; res() }
          playing.current = s
          s.start()
        })
        return
      } catch { /* fall back to the phone's own voice */ }
    }
    const text = a.spoken || a.text
    if (!text || typeof speechSynthesis === 'undefined') return
    await new Promise<void>(res => {
      const u = new SpeechSynthesisUtterance(text)
      u.lang = lang === 'he' ? 'he-IL' : 'en-US'
      const safety = setTimeout(res, 20_000 + text.length * 120)
      u.onend = u.onerror = () => { clearTimeout(safety); res() }
      speechSynthesis.speak(u)
    })
  }, [lang])

  const stop = useCallback(() => {
    if (!active.current) return
    active.current = false
    abortListen.current?.()
    try { playing.current?.stop() } catch { /* already ended */ }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    ticks(false)
    tone(660, 120); tone(440, 160, 130)
    void wake.current?.release().catch(() => undefined)
    wake.current = null
    dropMic(10_000)
    const c = ctx.current
    ctx.current = null
    setTimeout(() => void c?.close().catch(() => undefined), 400)
    setStatus('off')
  }, [ticks, tone])

  /** Skip the answer being read aloud and listen again. */
  const skip = useCallback(() => {
    try { playing.current?.stop() } catch { /* already ended */ }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
  }, [])

  /** Must be called straight from the tap: iPhone only allows sound and the microphone after a tap. */
  const start = useCallback(async () => {
    if (active.current) return
    setProblem(null); setHeard('')
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const c = new AC()
    ctx.current = c
    void c.resume()
    const silent = c.createBuffer(1, 1, 22050), s0 = c.createBufferSource()
    s0.buffer = silent; s0.connect(c.destination); s0.start()
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.speak(new SpeechSynthesisUtterance(''))
    active.current = true
    let stream: MediaStream
    try { stream = await holdMic() } catch (e) {
      active.current = false; ctx.current = null; void c.close()
      setProblem(e instanceof DOMException && e.name === 'NotAllowedError' ? 'not-allowed' : 'start-failed')
      return
    }
    // iPhone may pause the sound engine when the microphone opens; without this the level meter reads silence.
    if (c.state !== 'running') await c.resume().catch(() => undefined)
    try { wake.current = await navigator.wakeLock?.request('screen') ?? null } catch { wake.current = null }
    warmUp()

    let failures = 0
    while (active.current) {
      setStatus('listening')
      tone(660, 90); tone(880, 120, 100)
      await new Promise(r => setTimeout(r, 260))      // let the beep finish, or it is measured as background noise
      if (!active.current) break
      if (ctx.current && ctx.current.state !== 'running') await ctx.current.resume().catch(() => undefined)
      const got = await listenOnce(stream)
      if (!active.current) break
      if (got === 'timeout' || got === 'silent-mic') { stop(); setProblem(got === 'timeout' ? 'idle' : 'silent-mic'); break }
      if (!got) continue
      setStatus('thinking'); ticks(true)
      try {
        const q = (await transcribeAudio(got.blob, lang, got.seconds)).trim()
        if (!active.current) break
        if (!q) { ticks(false); continue }
        setHeard(q)
        if (isStopPhrase(q)) { stop(); break }
        const a = await askRef.current(q)
        ticks(false)
        if (!active.current) break
        setStatus('speaking')
        await play(a)
        failures = 0
        setProblem(null)
      } catch (e) {
        ticks(false)
        setProblem(e instanceof Error ? e.message : String(e))
        tone(240, 160); tone(240, 160, 220)
        if (++failures >= 3) { stop(); break }
      }
    }
  }, [lang, listenOnce, play, stop, ticks, tone])

  // leaving the page or hiding it (screen locked, other app) ends the conversation
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') stop() }
    document.addEventListener('visibilitychange', onHide)
    return () => { document.removeEventListener('visibilitychange', onHide); stop() }
  }, [stop])

  return { status, problem, heard, start, stop, skip, on: status !== 'off' }
}
