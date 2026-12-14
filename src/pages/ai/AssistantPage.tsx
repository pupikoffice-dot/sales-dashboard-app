import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../context/LocaleContext'
import {
  AI_COMPANY_NAMES, deleteConversation, fetchConversations, fetchMessages, fetchMyCompanies, sendMessage, setFeedback,
  type AiMessage,
} from '../../lib/aiChatApi'
import { parseMarkdown, type Block, type Inline } from '../../lib/ai/miniMarkdown'
import { useDictation } from '../../lib/ai/dictation'
import { fetchVoiceStatus, recordingSupported, useServerVoice } from '../../lib/ai/serverVoice'
import { talkSupported, useTalkMode, type TalkAnswer } from '../../lib/ai/talk'
import '../../styles/assistant.css'

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const inline = (inl: Inline[]): ReactNode[] =>
  inl.map((x, i) => x.t === 'b' ? <strong key={i}>{x.s}</strong> : x.t === 'code' ? <code key={i}>{x.s}</code> : <span key={i}>{x.s}</span>)

function Markdown({ text }: { text: string }) {
  const blocks: Block[] = parseMarkdown(text)
  return (
    <div dir="auto" className="ai-md">
      {blocks.map((b, i) => {
        if (b.k === 'p') return <p key={i}>{inline(b.inl)}</p>
        if (b.k === 'h') return <h4 key={i}>{inline(b.inl)}</h4>
        if (b.k === 'ul') return <ul key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>
        if (b.k === 'ol') return <ol key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ol>
        if (b.k !== 'table') return null
        return (
          <div key={i} className="ai-tbl">
            <table>
              <thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        )
      })}
    </div>
  )
}

const MicIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
)

const TalkIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
  </svg>
)

const SendIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
)

/** AI assistant: ask questions about the data. What it can read is decided by the database from the signed-in user's own rights. */
export function AssistantPage() {
  const { t, locale } = useLocale()
  const qc = useQueryClient()
  const [convId, setConvId] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<AiMessage[]>([])
  const [text, setText] = useState('')
  const [deep, setDeep] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const textRef = useRef('')
  textRef.current = text
  const getText = useCallback(() => textRef.current, [])
  const dictation = useDictation(locale, getText, setText)
  const voiceOn = useQuery({ queryKey: ['ai-voice-status'], queryFn: fetchVoiceStatus, staleTime: 5 * 60_000 })
  const serverVoice = useServerVoice(locale, getText, setText)
  // Server-side speech-to-text (good Hebrew) when switched on in the AI settings; otherwise the browser's own dictation.
  const useServer = voiceOn.data?.enabled === true && recordingSupported()
  const mic = useServer
    ? { show: true, on: serverVoice.recording, busy: serverVoice.busy, problem: serverVoice.problem, toggle: serverVoice.recording ? serverVoice.stop : () => void serverVoice.start() }
    : { show: dictation.supported, on: dictation.listening, busy: false, problem: dictation.problem, toggle: dictation.listening ? dictation.stop : dictation.start }
  const convs = useQuery({ queryKey: ['ai-conversations'], queryFn: fetchConversations })
  const myCos = useQuery({ queryKey: ['ai-my-companies'], queryFn: fetchMyCompanies, staleTime: 5 * 60_000 })
  const allCos = myCos.data ?? []
  // Companies ticked for the next question. Remembered in this browser; starts as all of the user's companies.
  const [picked, setPicked] = useState<string[] | null>(() => {
    try { const s = JSON.parse(localStorage.getItem('ai-companies') ?? 'null'); return Array.isArray(s) ? s.filter((x): x is string => typeof x === 'string') : null } catch { return null }
  })
  const chosen = allCos.filter(c => (picked ?? allCos).includes(c))
  const scope = chosen.length ? chosen : allCos      // never empty: nothing ticked = all of the user's own
  const toggleCo = (c: string) => {
    const cur = scope.includes(c) ? scope.filter(x => x !== c) : [...scope, c]
    if (!cur.length) return                          // at least one stays ticked
    setPicked(cur)
    try { localStorage.setItem('ai-companies', JSON.stringify(cur)) } catch { /* private mode: choice just isn't remembered */ }
  }

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length])
  // the box grows with what is typed, up to its maximum height
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    if (text) el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [text])

  // Talk mode reads these from a long-running loop, so it needs the latest values, not the ones from when it started.
  const live = useRef({ convId, deep, scope })
  live.current = { convId, deep, scope }
  const lang: 'he' | 'en' = locale === 'he' ? 'he' : 'en'
  const askTalk = async (q: string): Promise<TalkAnswer> => {
    setError(null)
    setMsgs(m => [...m, { id: null, role: 'user', content: q, meta: {} }])
    try {
      const r = await sendMessage(q, live.current.convId, live.current.deep, live.current.scope, { lang })
      live.current.convId = r.conversation_id
      setConvId(r.conversation_id)
      setMsgs(m => [...m, r.message])
      void qc.invalidateQueries({ queryKey: ['ai-conversations'] })
      return { text: r.message.content, ...r.talk }
    } catch (e) { setError(errText(e)); throw e }
  }
  const talk = useTalkMode(lang, askTalk)
  const canTalk = useServer && talkSupported()

  const send = useMutation({
    mutationFn: (q: string) => sendMessage(q, convId, deep, scope),
    onSuccess: r => {
      setConvId(r.conversation_id)
      setMsgs(m => [...m, r.message])
      void qc.invalidateQueries({ queryKey: ['ai-conversations'] })
    },
    onError: e => setError(errText(e)),
  })

  const ask = () => {
    const q = text.trim()
    if (!q || send.isPending) return
    dictation.cancel()
    serverVoice.cancel()
    setError(null)
    setMsgs(m => [...m, { id: null, role: 'user', content: q, meta: {} }])
    setText('')
    send.mutate(q)
  }

  const open = async (id: string) => {
    setError(null)
    try { setMsgs(await fetchMessages(id)); setConvId(id) } catch (e) { setError(errText(e)) }
  }
  const fresh = () => { setConvId(null); setMsgs([]); setError(null) }
  const remove = async (id: string) => {
    if (!window.confirm(t('assistant.deleteConfirm'))) return
    try { await deleteConversation(id); if (id === convId) fresh(); void qc.invalidateQueries({ queryKey: ['ai-conversations'] }) } catch (e) { setError(errText(e)) }
  }
  const thumb = async (m: AiMessage, v: 1 | -1) => {
    if (m.id === null) return
    const next = m.feedback === v ? null : v
    try { await setFeedback(m.id, next); setMsgs(all => all.map(x => (x.id === m.id ? { ...x, feedback: next } : x))) } catch (e) { setError(errText(e)) }
  }

  const empty = msgs.length === 0
  const voiceProblem = mic.problem ?? talk.problem
  const alertText = error ?? (voiceProblem === null ? null : voiceProblem === 'not-allowed' ? t('assistant.micDenied') : voiceProblem === 'idle' ? t('assistant.talkIdle') : `${t('assistant.micFailed')} (${voiceProblem})`)

  return (
    <div className="ai-chat">
      <aside className="ai-side">
        <button type="button" className="ai-new" onClick={fresh}>
          <span aria-hidden="true">＋</span> {t('assistant.new').replace(/^\+\s*/, '')}
        </button>
        {(convs.data ?? []).length > 0 && <div className="ai-side-label">{t('assistant.recent')}</div>}
        {(convs.data ?? []).map(c => (
          <div key={c.id} className={`ai-conv${c.id === convId ? ' on' : ''}`}>
            <button type="button" className="ai-conv-btn" onClick={() => void open(c.id)} title={c.title}>{c.title || '…'}</button>
            <button type="button" className="ai-conv-del" aria-label={t('assistant.delete')} title={t('assistant.delete')} onClick={() => void remove(c.id)}>×</button>
          </div>
        ))}
      </aside>

      <div className="ai-main">
        <div className="ai-scroll">
          {empty && !send.isPending && !talk.on ? (
            <div className="ai-hello">
              <div className="ai-spark" aria-hidden="true">✦</div>
              <h1>{t('assistant.hello')}</h1>
              <p>{t('assistant.intro')}</p>
              <div className="ai-ideas">
                {(['assistant.ex1', 'assistant.ex2', 'assistant.ex3'] as const).map(k => (
                  <button key={k} type="button" className="ai-idea" onClick={() => { setText(t(k)); box.current?.focus() }}>{t(k)}</button>
                ))}
              </div>
            </div>
          ) : (
            <div className="ai-col">
              {msgs.map((m, i) => m.role === 'user' ? (
                <div key={i} dir="auto" className="ai-user">{m.content}</div>
              ) : (
                <div key={i} className="ai-bot">
                  <div className="ai-bot-icon" aria-hidden="true">✦</div>
                  <div className="ai-bot-body">
                    <Markdown text={m.content} />
                    <div className="ai-meta">
                      {m.id !== null && (
                        <>
                          <button type="button" className={`ai-thumb${m.feedback === 1 ? ' on' : ''}`} aria-label={t('assistant.good')} title={t('assistant.good')} onClick={() => void thumb(m, 1)}>👍</button>
                          <button type="button" className={`ai-thumb${m.feedback === -1 ? ' on' : ''}`} aria-label={t('assistant.bad')} title={t('assistant.bad')} onClick={() => void thumb(m, -1)}>👎</button>
                        </>
                      )}
                      <span>
                        {(m.meta.companies ?? []).length > 1 ? `${(m.meta.companies ?? []).map(c => AI_COMPANY_NAMES[c] ?? c).join(' + ')} · ` : ''}
                        {m.meta.label ?? m.meta.model ?? ''}
                        {m.meta.mode ? ` · ${t(m.meta.mode === 'analysis' ? 'assistant.mode.analysis' : 'assistant.mode.lookup')}` : ''}
                        {typeof m.meta.cost_usd === 'number' ? ` · $${m.meta.cost_usd < 0.01 ? m.meta.cost_usd.toFixed(4) : m.meta.cost_usd.toFixed(3)}` : ''}
                        {m.meta.ms ? ` · ${(m.meta.ms / 1000).toFixed(1)} s` : ''}
                      </span>
                      {m.meta.note && <span>{m.meta.note}</span>}
                    </div>
                  </div>
                </div>
              ))}
              {(send.isPending || talk.status === 'thinking') && (
                <div className="ai-bot" role="status" aria-label={t('assistant.thinking')}>
                  <div className="ai-bot-icon" aria-hidden="true">✦</div>
                  <div className="ai-bot-body"><div className="ai-think"><i /><i /><i /></div></div>
                </div>
              )}
              {alertText && <div role="alert" className="ai-err">{alertText}</div>}
              <div ref={bottom} />
            </div>
          )}
          {empty && !send.isPending && !talk.on && alertText && <div role="alert" className="ai-err" style={{ maxWidth: 760, margin: '16px auto 0' }}>{alertText}</div>}
        </div>

        <div className="ai-dock">
          {talk.on ? (
            <div className={`ai-talk ${talk.status}`} role="status" aria-live="polite">
              <button type="button" className="ai-talk-orb" onClick={talk.stop} aria-label={t('assistant.talkStop')} title={t('assistant.talkStop')}>
                <span className="ai-talk-ring" aria-hidden="true" /><TalkIcon />
              </button>
              <div className="ai-talk-state">{t(`assistant.talk.${talk.status}` as const)}</div>
              {talk.heard && <div className="ai-talk-heard" dir="auto">{t('assistant.talkHeard')}: “{talk.heard}”</div>}
              <div className="ai-talk-actions">
                {talk.status === 'speaking' && <button type="button" className="ai-talk-btn" onClick={talk.skip}>{t('assistant.talkSkip')}</button>}
                <button type="button" className="ai-talk-btn stop" onClick={talk.stop}>{t('assistant.talkStop')}</button>
              </div>
              <div className="ai-talk-say">{t('assistant.talkSay')}</div>
            </div>
          ) : (
          <div className="ai-box">
            <textarea
              ref={box} dir="auto" rows={1} value={text} placeholder={t('assistant.placeholder')}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask() } }}
            />
            <div className="ai-tools">
              <div className="ai-left">
              {allCos.length > 1 && (
                <div className="ai-cos" role="group" aria-label={t('assistant.companies')} title={t('assistant.companiesHint')}>
                  {allCos.map(c => (
                    <button key={c} type="button" className="ai-co" aria-pressed={scope.includes(c)} onClick={() => toggleCo(c)}>
                      {AI_COMPANY_NAMES[c] ?? c}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="ai-deep" aria-pressed={deep} onClick={() => setDeep(d => !d)} title={t('assistant.deepHint')}>
                <span aria-hidden="true">✦</span> {t('assistant.deep')}
              </button>
              </div>
              <div className="ai-right">
                {canTalk && (
                  <button type="button" className="ai-talk-start" onClick={() => void talk.start()} disabled={mic.on || mic.busy || send.isPending}
                    aria-label={t('assistant.talkHint')} title={t('assistant.talkHint')}>
                    <TalkIcon /><span>{t('assistant.talk')}</span>
                  </button>
                )}
                {mic.show && (
                  <button
                    type="button" className={`ai-mic${mic.on ? ' on' : ''}`} aria-pressed={mic.on} aria-busy={mic.busy} disabled={mic.busy}
                    onClick={mic.toggle}
                    aria-label={t(mic.on ? 'assistant.micStop' : 'assistant.mic')} title={t(mic.on ? 'assistant.micStop' : 'assistant.mic')}
                  >
                    <MicIcon />
                  </button>
                )}
              <button type="button" className="ai-send" disabled={send.isPending || !text.trim()} onClick={ask} aria-label={t('assistant.send')} title={t('assistant.send')}>
                <SendIcon />
              </button>
              </div>
            </div>
          </div>
          )}
          <div className="ai-foot">{t('assistant.footer')}</div>
        </div>
      </div>
    </div>
  )
}
