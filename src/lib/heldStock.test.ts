import { describe, expect, it } from 'vitest'
import { heldView } from './heldStock'

const status = (file_modified_at: string | null, items: number) => ({ file_modified_at, items, loaded_at: '2026-12-27T20:00:00Z' })

describe('heldView', () => {
  it('never shows rows when there is no current file', () => {
    expect(heldView(status(null, 0))).toBe('none')
  })
  it('says when a company has no held warehouse at all', () => {
    expect(heldView(null)).toBe('untracked')
  })
  it('tells an empty warehouse from a missing file', () => {
    expect(heldView(status('2026-12-27T20:00:00Z', 0))).toBe('empty')
    expect(heldView(status('2026-12-27T20:00:00Z', 3))).toBe('list')
  })
})
