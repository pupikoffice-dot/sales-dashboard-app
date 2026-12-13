// Stage 4c: approved examples. Picks the few approved examples that look like the user's question and turns them into
// instruction lines. An example is a question, the tools that answered it and the owner's note, never an answer's figures.

export interface AiExample { question: string; note: string; tools: string[] }

/** Lower-case words of 2+ letters/digits, English and Hebrew; punctuation and the Hebrew one-letter prefixes are ignored. */
export function words(s: string): Set<string> {
  const out = new Set<string>()
  for (const w of s.toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (w.length >= 2) out.add(w)
  return out
}

/** Share of the SMALLER word set that also appears in the other one (0..1), so a short question still matches a long example and
 *  the other way round. Needs at least 2 shared words, so one common word never matches by itself. */
export function similarity(question: string, example: string): number {
  const a = words(question), b = words(example)
  if (!a.size || !b.size) return 0
  let hit = 0
  for (const w of b) if (a.has(w)) hit++
  return hit >= 2 ? hit / Math.min(a.size, b.size) : 0
}

/** The best matching examples (at most `n`), none below `min` similarity. */
export function pickExamples(question: string, examples: AiExample[], n = 3, min = 0.6): AiExample[] {
  return examples
    .map(e => ({ e, s: similarity(question, e.question) }))
    .filter(x => x.s >= min)
    .sort((x, y) => y.s - x.s)
    .slice(0, n)
    .map(x => x.e)
}

export function exampleLines(examples: AiExample[] | undefined, maxChars = 3000): string[] {
  const out: string[] = []
  let used = 0
  for (const e of examples ?? []) {
    const tools = [...new Set(e.tools)]
    const how = [tools.length ? `answered with the tools: ${tools.join(', ')}` : '', e.note.trim()].filter(Boolean).join('. ')
    const line = `- "${e.question.trim().slice(0, 300)}" -> ${how || 'approved'}`
    if (used + line.length > maxChars) break
    out.push(line); used += line.length
  }
  return out
}
