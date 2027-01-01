import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { addDropdowns } from './xlsxDropdown'

function twoSheets(): Uint8Array {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Item number', 'Category number'], ['A', '']]), 'Needs category')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Category number', 'Choose'], ['04', '04 - אנימה']]), 'Valid categories')
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}

const part = (bytes: Uint8Array, path: string) => {
  const entry = XLSX.CFB.find(XLSX.CFB.read(bytes, { type: 'array' }), path)
  return new TextDecoder().decode(Uint8Array.from(entry?.content as ArrayLike<number>))
}

describe('addDropdowns', () => {
  const out = addDropdowns(XLSX, twoSheets(), [[{ ref: 'B2:B2', source: "'Valid categories'!$B$2:$B$2" }], undefined])

  it('puts a list on the first sheet only, before the parts that must follow it', () => {
    const xml = part(out, 'Root Entry/xl/worksheets/sheet1.xml')
    expect(xml).toContain('<dataValidations count="1">')
    expect(xml).toContain('sqref="B2:B2"')
    expect(xml).toContain("<formula1>'Valid categories'!$B$2:$B$2</formula1>")
    const at = xml.indexOf('<dataValidations')
    expect(at).toBeGreaterThan(xml.indexOf('</sheetData>'))
    for (const later of ['<pageMargins', '<ignoredErrors']) if (xml.includes(later)) expect(at).toBeLessThan(xml.indexOf(later))
    expect(part(out, 'Root Entry/xl/worksheets/sheet2.xml')).not.toContain('dataValidations')
  })

  it('keeps the file readable, with text numbers still text', () => {
    const wb = XLSX.read(out, { type: 'array' })
    expect(wb.SheetNames).toEqual(['Needs category', 'Valid categories'])
    expect(wb.Sheets['Valid categories'].A2).toMatchObject({ t: 's', v: '04' })
    expect(wb.Sheets['Valid categories'].B2.v).toBe('04 - אנימה')
  })
})
