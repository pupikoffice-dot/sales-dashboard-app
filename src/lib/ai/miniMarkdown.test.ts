import { describe, expect, it } from 'vitest'
import { parseMarkdown } from './miniMarkdown'

describe('parseMarkdown', () => {
  it('reads a pipe table with bold cells', () => {
    const b = parseMarkdown('| Client | Net |\n|---|---:|\n| **KSP** | 1,200 |\n| Dizengoff | 900 |')
    expect(b).toHaveLength(1)
    const t = b[0] as Extract<(typeof b)[number], { k: 'table' }>
    expect(t.head).toHaveLength(2)
    expect(t.rows).toHaveLength(2)
    expect(t.rows[0][0]).toEqual([{ t: 'b', s: 'KSP' }])
  })
  it('reads lists, headings and paragraphs', () => {
    const b = parseMarkdown('## Title\n\nHello `x`\nworld\n\n- a\n- b\n\n1. one\n2. two')
    expect(b.map(x => x.k)).toEqual(['h', 'p', 'ul', 'ol'])
  })
  it('never produces HTML: markup stays text', () => {
    const b = parseMarkdown('<img src=x onerror=alert(1)> **ok**')
    expect(b[0]).toEqual({ k: 'p', inl: [{ t: 'text', s: '<img src=x onerror=alert(1)> ' }, { t: 'b', s: 'ok' }] })
  })
})
