import { describe, expect, it } from 'vitest'
import { dictationLang, joinDictation } from './dictation'

describe('dictation helpers', () => {
  it('adds spoken words after typed text with one space', () => {
    expect(joinDictation('hello', 'world')).toBe('hello world')
    expect(joinDictation('hello ', ' world ')).toBe('hello world')
    expect(joinDictation('', 'שלום')).toBe('שלום')
  })
  it('leaves the text alone when nothing was heard', () => {
    expect(joinDictation('abc', '   ')).toBe('abc')
  })
  it('listens in Hebrew for the Hebrew dashboard, English otherwise', () => {
    expect(dictationLang('he')).toBe('he-IL')
    expect(dictationLang('en')).toBe('en-US')
  })
})
