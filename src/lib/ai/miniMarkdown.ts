// A tiny, safe markdown reader for assistant answers: paragraphs, bullet / numbered lists, headings, pipe tables, **bold**, `code`.
// It returns plain data (no HTML), so the page renders it with React elements and nothing from the model is ever injected as HTML.

export type Inline = { t: 'text' | 'b' | 'code'; s: string }
export type Block =
  | { k: 'p'; inl: Inline[] }
  | { k: 'h'; inl: Inline[] }
  | { k: 'ul' | 'ol'; items: Inline[][] }
  | { k: 'table'; head: Inline[][]; rows: Inline[][][] }

export function parseInline(s: string): Inline[] {
  const out: Inline[] = []
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g
  let last = 0, m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ t: 'text', s: s.slice(last, m.index) })
    out.push(m[1] !== undefined ? { t: 'b', s: m[1] } : { t: 'code', s: m[2] })
    last = m.index + m[0].length
  }
  if (last < s.length) out.push({ t: 'text', s: s.slice(last) })
  return out
}

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
const isSep = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r/g, '').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (line.includes('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = cells(line).map(parseInline)
      i += 2
      const rows: Inline[][][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(cells(lines[i]).map(parseInline)); i++ }
      blocks.push({ k: 'table', head, rows })
      continue
    }
    const h = /^#{1,4}\s+(.*)$/.exec(line)
    if (h) { blocks.push({ k: 'h', inl: parseInline(h[1]) }); i++; continue }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: Inline[][] = []
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) { items.push(parseInline(lines[i].replace(/^\s*[-*•]\s+/, ''))); i++ }
      blocks.push({ k: 'ul', items }); continue
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: Inline[][] = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(parseInline(lines[i].replace(/^\s*\d+[.)]\s+/, ''))); i++ }
      blocks.push({ k: 'ol', items }); continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && isSep(lines[i + 1]))) { para.push(lines[i]); i++ }
    blocks.push({ k: 'p', inl: parseInline(para.join(' ')) })
  }
  return blocks
}
