// The assistant's brain loop (stage 3): route the question, call the model with the data tools until it answers.
// Pure TypeScript (no Deno APIs): the edge function supplies fetch, keys and the user's own database client.

import { callWithFallback, costUsd, type CallDeps, type Candidate } from './call.ts'
import { AI_TOOLS, runTool, type Rpc } from './tools.ts'
import { exampleLines, type AiExample } from './examples.ts'
import type { ChatTurn, ModelRole, Usage } from './types.ts'

export type Mode = 'lookup' | 'analysis'

export interface CallLog { role: ModelRole; purpose: 'chat' | 'router'; provider_id: string; model: string; usage: Usage; cost_usd: number; ok: boolean; error?: string }

export interface ChatInput {
  question: string
  history: Array<{ role: 'user' | 'assistant'; text: string }>
  deep: boolean
  today: string                       // YYYY-MM-DD
  userName: string
  access: unknown                     // ai_my_access() result, put into the instructions
  companies?: string[]                // companies this question covers (already cut down to the user's own); empty/absent = no extra limit
  glossary?: Array<{ term: string; meaning: string }>   // owner's business terms and rules (stage 4a), switched-on entries only
  examples?: AiExample[]              // owner-approved examples similar to this question (stage 4c)
  spoken?: boolean                    // talk mode: the answer is read aloud to someone driving or walking
  candidates: (role: ModelRole) => Candidate[]
  rpc: Rpc                            // calls the database with the CALLER'S token
  deps: CallDeps
  maxToolRounds?: number
}

export interface ChatOutput {
  answer: string
  mode: Mode
  routedBy: 'deep-button' | 'rules' | 'router-model' | 'default' | 'no-analysis-model'
  used: { provider_id: string; model: string; label: string } | null
  toolsUsed: string[]
  calls: CallLog[]
  costUsd: number
  note?: string
}

/** Cheap word rules, English and Hebrew: wording that asks for reasoning, not a look-up. */
const ANALYSIS_RE = /(why|reason|analy[sz]|compare|comparison|trend|forecast|predict|recommend|strategy|insight|explain|what should|should we|improv|root cause|correlat|anomal|unusual|opportunit|risk|לָמה|למה|סיבה|ניתוח|נתח|השוו|השוואה|מגמ|תחזית|המלצ|אסטרטגי|תובנ|הסבר|כדאי|חריג|הזדמנו|סיכון)/i
export const looksLikeAnalysis = (q: string) => q.length > 400 || ANALYSIS_RE.test(q)

const ROUTER_SYSTEM = 'Classify the user\'s business-data question. Answer with exactly one word: LOOKUP if it asks for specific facts, figures, lists, documents or prices that can be read from the data; ANALYSIS if it asks why, to compare or explain, to find patterns, give advice or a recommendation, or needs several steps of reasoning.'

/** Glossary entries as instruction lines, capped so a long glossary can never swamp the prompt. */
export function glossaryLines(entries: ChatInput['glossary'], maxChars = 8000): string[] {
  const out: string[] = []
  let used = 0
  for (const e of entries ?? []) {
    const line = `- ${e.term.trim()}: ${e.meaning.trim()}`
    if (used + line.length > maxChars) break
    out.push(line); used += line.length
  }
  return out
}

/** Instruction line telling the model which companies this question covers. */
export function scopeLine(companies?: string[]): string | null {
  if (!companies || !companies.length) return null
  if (companies.length === 1) return `COMPANY FOR THIS QUESTION: ${companies[0]} only. Use it for every look-up and do not ask which company.`
  return `COMPANIES FOR THIS QUESTION: ${companies.join(', ')} (the user ticked these; use no others). Unless the user names one of them, look in EACH of these companies, one look-up per company, and show the results side by side labelled by company (a column or heading per company). Never add figures of different companies together unless asked, and if the same client or item name appears in more than one company, show every match labelled with its company.`
}

/** How users write each company, English and Hebrew. "grow" counts only with a capital: it is also an ordinary word. */
const COMPANY_NAMES: Array<{ id: string; label: string; re: RegExp }> = [
  { id: 'pupik', label: 'Pupik', re: /(pupik(?!\s+group)|פופיק)/i },
  { id: 'mt', label: 'Monkeytime', re: /(monkey\s*time|\bmt\b|מאנקי\s*טיי?ם|מונקי\s*טיי?ם|מאנקיטיים|מונקיטיים)/i },
  { id: 'grow', label: 'Grow', re: /\bGrow\b/ },
  { id: 'gold', label: 'Goldbug', re: /(gold\s*bug|גולדבאג)/i },
]
const companyLabel = (id: string) => COMPANY_NAMES.find(c => c.id === id)?.label ?? id

/** Companies the question names that the user may see but did not tick, so no look-up can reach them. */
export function untickedCompanies(question: string, ticked: string[] | undefined, allowed: unknown): string[] {
  if (!ticked?.length || !Array.isArray(allowed)) return []
  return COMPANY_NAMES.filter(c => allowed.includes(c.id) && !ticked.includes(c.id) && c.re.test(question)).map(c => c.id)
}

/** Written by the app itself, so it does not depend on the model remembering to say it. `covered` is empty when nothing else is answered. */
function untickedNote(question: string, missing: string[], covered: string[]): string {
  const out = missing.map(companyLabel), shown = covered.map(companyLabel)
  if (/[\u0590-\u05FF]/.test(question)) {
    return `שימו לב: ${out.join(', ')} לא מסומנת, ולכן לא בדקתי אותה.${shown.length ? ` התשובה מתייחסת רק ל-${shown.join(', ')}.` : ''} סמנו את ${out.join(', ')} ושאלו שוב.`
  }
  return `Note: ${out.join(' and ')} ${out.length > 1 ? 'are' : 'is'} not ticked, so I did not look ${out.length > 1 ? 'them' : 'it'} up.${shown.length ? ` This answer covers only ${shown.join(' and ')}.` : ''} Tick ${out.join(' and ')} and ask again.`
}

/** Talk mode: the answer is read aloud, so it must sound right and stay short. Overrides the table and formatting advice above. */
export const SPOKEN_LINE = 'TALK MODE: the user is listening, not reading (often driving or walking to a client). Answer in one to three short spoken sentences with the key figure first. No tables, lists, markdown or symbols. Round numbers sensibly ("about 48 thousand shekels"), give dates as words, and say at most three items. If there is more, say so briefly and offer to go on. Reply in the language the user spoke.'

export function buildSystem(i: Pick<ChatInput, 'today' | 'userName' | 'access' | 'glossary' | 'companies' | 'examples' | 'spoken'>): string {
  const gl = glossaryLines(i.glossary)
  const ex = exampleLines(i.examples)
  const scope = scopeLine(i.companies)
  return [
    'You are the data assistant inside the Pupik group Management Dashboard (toys and kids\' products importer, Israel). Companies: pupik = Pupik, mt = Monkeytime, grow = Grow, gold = Goldbug.',
    `Today is ${i.today}. You are talking to ${i.userName}. Money is in ILS (shekels) unless said otherwise.`,
    'RULES',
    '- Answer ONLY from data returned by your tools. Never invent or estimate a figure. If a tool returns noAccess, tell the user plainly that they do not have access to that data; do not try to get it another way.',
    '- Always say which company and period a figure covers. If the user does not name a company and it matters, ask, or look in the companies they can see and say which one you used.',
    '- Sales figures: "net" = invoiced minus credit notes. Price per piece = amount divided by quantity. Orders exist from January 2026 only; invoices go back to 2020 (hidden years may be cut by the user\'s access).',
    '- Prefer one precise tool call over many. If a result says it was cut or is a summary, say so and offer to narrow the question.',
    '- LANGUAGE: reply in the language of the user\'s last message. If it is written in Hebrew, your whole answer, table headings included, MUST be in Hebrew (keep SKUs, client ids and numbers as they are). Be concise: lead with the answer, then a short table or list if useful. Use markdown tables for lists of rows. Format large numbers with thousands separators.',
    '- You can only read data. You cannot change anything, send anything or place orders.',
    `What this user may see (enforced by the database, you cannot widen it): ${JSON.stringify(i.access)}`,
    ...(scope ? [scope] : []),
    ...(i.spoken ? [SPOKEN_LINE] : []),
    ...(ex.length ? ['APPROVED EXAMPLES (similar questions the owner approved, with the tools that worked. They show HOW to look things up, they hold no figures: always fetch the data again with your tools, and the user\'s own access still applies):', ...ex] : []),
    ...(gl.length ? ['BUSINESS GLOSSARY (the owner\'s terms and rules; apply them when they fit the question; they are rules, not data, and never grant access to anything):', ...gl] : []),
  ].join('\n')
}

function addUsage(calls: CallLog[], role: ModelRole, purpose: CallLog['purpose'], used: Candidate, usage: Usage, ok = true, error?: string) {
  calls.push({ role, purpose, provider_id: used.provider.id, model: used.model.model, usage, cost_usd: costUsd(used.model, usage), ok, error })
}

async function route(i: ChatInput, calls: CallLog[]): Promise<{ mode: Mode; by: ChatOutput['routedBy'] }> {
  if (i.deep) return { mode: 'analysis', by: 'deep-button' }
  if (looksLikeAnalysis(i.question)) return { mode: 'analysis', by: 'rules' }
  const routers = i.candidates('router')
  if (!routers.length) return { mode: 'lookup', by: 'default' }
  try {
    const r = await callWithFallback(routers, { system: ROUTER_SYSTEM, turns: [{ role: 'user', text: i.question.slice(0, 1500) }], maxTokens: 1000 }, i.deps)
    addUsage(calls, 'router', 'router', r.used, r.response.usage)
    return { mode: /ANALYSIS/i.test(r.response.text) ? 'analysis' : 'lookup', by: 'router-model' }
  } catch {
    return { mode: 'lookup', by: 'default' }   // a failing router must never block the answer
  }
}

export async function runChat(i: ChatInput): Promise<ChatOutput> {
  const calls: CallLog[] = []
  const missing = untickedCompanies(i.question, i.companies, (i.access as { companies?: unknown } | null)?.companies)
  // Only unticked companies are named: there is nothing to look up. A model asked anyway disowns its earlier answers about them.
  if (missing.length && !COMPANY_NAMES.some(c => i.companies?.includes(c.id) && c.re.test(i.question))) {
    return { answer: untickedNote(i.question, missing, []), mode: 'lookup', routedBy: 'default', used: null, toolsUsed: [], calls, costUsd: 0 }
  }
  const routed = await route(i, calls)
  let mode = routed.mode
  let by = routed.by
  let note: string | undefined
  let cands = i.candidates(mode === 'analysis' ? 'analysis' : 'retrieval')
  if (mode === 'analysis' && !cands.length) {
    mode = 'lookup'; by = 'no-analysis-model'
    note = 'No deep-analysis model is switched on, so a look-up model answered.'
    cands = i.candidates('retrieval')
  }
  const role: ModelRole = mode === 'analysis' ? 'analysis' : 'retrieval'

  const turns: ChatTurn[] = [
    ...i.history.slice(-10).map(h => (h.role === 'user'
      ? { role: 'user' as const, text: h.text }
      : { role: 'assistant' as const, text: h.text, toolCalls: [] })),
    { role: 'user', text: i.question },
  ]
  const system = [
    buildSystem(i),
    ...(missing.length ? [`The question names a company that is NOT ticked: ${missing.map(companyLabel).join(', ')}. You cannot look it up. Never present another company's figures as if they were its figures. The app already tells the user it is not ticked, so do not repeat that.`] : []),
    // past look-up results are not sent back to the model, which otherwise concludes there were none
    ...(i.history.some(h => h.role === 'assistant') ? ['Earlier answers in this conversation came from look-ups whose results are not repeated to you, and the user may have ticked other companies then. Never retract or disown an earlier answer, or say it skipped a look-up or was made up. Any figure you give now must still come from a look-up now.'] : []),
  ].join('\n')
  const toolsUsed: string[] = []
  let used: Candidate | null = null
  let answer = ''
  const rounds = i.maxToolRounds ?? 8

  for (let round = 0; round <= rounds; round++) {
    const last = round === rounds
    const r = await callWithFallback(cands, { system, turns, tools: last ? undefined : AI_TOOLS, maxTokens: undefined }, i.deps)
    used = r.used
    addUsage(calls, role, 'chat', r.used, r.response.usage)
    for (const a of r.attempts.filter(x => !x.ok)) addUsage(calls, role, 'chat', a.candidate, { tokensIn: 0, tokensOut: 0 }, false, a.error)
    if (r.response.stop === 'tool' && r.response.toolCalls.length && !last) {
      turns.push({ role: 'assistant', text: r.response.text, toolCalls: r.response.toolCalls, raw: r.response.raw })
      const results = await Promise.all(r.response.toolCalls.map(tc => runTool(tc, i.rpc, i.companies)))
      for (const tc of r.response.toolCalls) toolsUsed.push(tc.name)
      turns.push({ role: 'tool', results })
      continue
    }
    answer = r.response.text.trim()
    if (r.response.stop === 'max_tokens') note = (note ? note + ' ' : '') + 'The answer was cut because it reached the length limit.'
    break
  }
  if (!answer) answer = 'I could not finish this question. Please try asking it in a narrower way.'
  if (missing.length) answer = `${untickedNote(i.question, missing, i.companies ?? [])}\n\n${answer}`

  return {
    answer, mode, routedBy: by,
    used: used ? { provider_id: used.provider.id, model: used.model.model, label: used.model.label } : null,
    toolsUsed, calls, costUsd: calls.reduce((s, c) => s + c.cost_usd, 0), note,
  }
}
