import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocale } from '../../context/LocaleContext'
import {
  deleteConversation, fetchConversations, fetchMessages, sendMessage, setFeedback,
  type AiMessage,
} from '../../lib/aiChatApi'
import { parseMarkdown, type Block, type Inline } from '../../lib/ai/miniMarkdown'

const GREY = '#6b7280', RED = '#c62828'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const inline = (inl: Inline[]): ReactNode[] =>
  inl.map((x, i) => x.t === 'b' ? <strong key={i}>{x.s}</strong> : x.t === 'code' ? <code key={i}>{x.s}</code> : <span key={i}>{x.s}</span>)

function Markdown({ text }: { text: string }) {
  const blocks: Block[] = parseMarkdown(text)
  return (
    <div dir="auto" style={{ lineHeight: 1.5 }}>
      {blocks.map((b, i) => {
        if (b.k === 'p') return <p key={i} style={{ margin: '0 0 8px' }}>{inline(b.inl)}</p>
        if (b.k === 'h') return <p key={i} style={{ margin: '8px 0 4px', fontWeight: 700 }}>{inline(b.inl)}</p>
        if (b.k === 'ul') return <ul key={i} style={{ margin: '0 0 8px', paddingInlineStart: 20 }}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>
        if (b.k === 'ol') return <ol key={i} style={{ margin: '0 0 8px', paddingInlineStart: 22 }}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ol>
        if (b.k !== 'table') return null
        return (
          <div key={i} style={{ overflowX: 'auto', margin: '0 0 8px' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: '0.92em' }}>
              <thead><tr>{b.head.map((c, j) => <th key={j} style={{ textAlign: 'start', padding: '3px 10px', borderBottom: '1px solid var(--border, #8884)' }}>{inline(c)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} style={{ padding: '3px 10px', borderBottom: '1px solid var(--border, #8882)' }}>{inline(c)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        )
      })}
    </div>
  )
}

/** AI assistant: ask questions about the data. What it can read is decided by the database from the signed-in user's own rights. */
export function AssistantPage() {
  const { t } = useLocale()
  const qc = useQueryClient()
  const [convId, setConvId] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<AiMessage[]>([])
  const [text, setText] = useState('')
  const [deep, setDeep] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const convs = useQuery({ queryKey: ['ai-conversations'], queryFn: fetchConversations })

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length])

  const send = useMutation({
    mutationFn: (q: string) => sendMessage(q, convId, deep),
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

  return (
    <div className="p-6" style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <aside style={{ width: 230, flex: '0 0 230px' }}>
        <button type="button" className="chip active" onClick={fresh} style={{ width: '100%', marginBottom: 8 }}>{t('assistant.new')}</button>
        <div style={{ display: 'grid', gap: 4 }}>
          {(convs.data ?? []).map(c => (
            <div key={c.id} style={{ display: 'flex', gap: 4 }}>
              <button type="button" className={`chip${c.id === convId ? ' active' : ''}`} onClick={() => void open(c.id)}
                style={{ flex: 1, textAlign: 'start', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.title}>
                {c.title || '…'}
              </button>
              <button type="button" className="chip" aria-label={t('assistant.delete')} onClick={() => void remove(c.id)}>×</button>
            </div>
          ))}
        </div>
      </aside>

      <section style={{ flex: '1 1 420px', minWidth: 0, maxWidth: 900 }}>
        <h1 style={{ marginTop: 0 }}>{t('assistant.title')}</h1>
        <p style={{ color: GREY }}>{t('assistant.intro')}</p>

        <div style={{ display: 'grid', gap: 10, margin: '12px 0' }}>
          {msgs.length === 0 && (
            <div style={{ color: GREY }}>
              <p style={{ margin: '0 0 4px' }}>{t('assistant.examples')}</p>
              {(['assistant.ex1', 'assistant.ex2', 'assistant.ex3'] as const).map(k => (
                <button key={k} type="button" className="chip" style={{ marginInlineEnd: 6, marginBottom: 6 }} onClick={() => setText(t(k))}>{t(k)}</button>
              ))}
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} style={{
              justifySelf: m.role === 'user' ? 'end' : 'start', maxWidth: '100%', padding: '8px 12px', borderRadius: 10,
              background: m.role === 'user' ? 'var(--accent-soft, #3b82f622)' : 'var(--card-bg, #8881)',
            }}>
              {m.role === 'user' ? <div dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div> : <Markdown text={m.content} />}
              {m.role === 'assistant' && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8em', color: GREY, marginTop: 4, flexWrap: 'wrap' }}>
                  <span>
                    {m.meta.label ?? m.meta.model ?? ''}
                    {m.meta.mode ? ` · ${t(m.meta.mode === 'analysis' ? 'assistant.mode.analysis' : 'assistant.mode.lookup')}` : ''}
                    {typeof m.meta.cost_usd === 'number' ? ` · $${m.meta.cost_usd < 0.01 ? m.meta.cost_usd.toFixed(4) : m.meta.cost_usd.toFixed(3)}` : ''}
                    {m.meta.ms ? ` · ${(m.meta.ms / 1000).toFixed(1)} s` : ''}
                  </span>
                  {m.meta.note && <span>{m.meta.note}</span>}
                  {m.id !== null && (
                    <>
                      <button type="button" className={`chip${m.feedback === 1 ? ' active' : ''}`} aria-label={t('assistant.good')} onClick={() => void thumb(m, 1)}>👍</button>
                      <button type="button" className={`chip${m.feedback === -1 ? ' active' : ''}`} aria-label={t('assistant.bad')} onClick={() => void thumb(m, -1)}>👎</button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          {send.isPending && <div style={{ color: GREY }}>{t('assistant.thinking')}</div>}
          {error && <div role="alert" style={{ color: RED }}>{error}</div>}
          <div ref={bottom} />
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <textarea
            className="sbar-search" dir="auto" rows={2} value={text} placeholder={t('assistant.placeholder')}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }}
            style={{ flex: '1 1 300px', resize: 'vertical' }}
          />
          <button type="button" className={`chip${deep ? ' active' : ''}`} aria-pressed={deep} onClick={() => setDeep(d => !d)} title={t('assistant.deepHint')}>
            {t('assistant.deep')}
          </button>
          <button type="button" className="chip active" disabled={send.isPending || !text.trim()} onClick={ask}>{t('assistant.send')}</button>
        </div>
        <p style={{ color: GREY, fontSize: '0.85em' }}>{t('assistant.footer')}</p>
      </section>
    </div>
  )
}
