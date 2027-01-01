// The spreadsheet library we use cannot write dropdown lists, so they are added to the
// finished file: an .xlsx is a zip of XML parts and the library can rewrite the zip.

/** A dropdown on `ref` (e.g. "E2:E20") offering the cells of `source` (e.g. "'Other sheet'!$A$2:$A$9"). */
export interface DropdownList {
  ref: string
  source: string
}

// parts that the file format requires to come after the dropdown lists
const AFTER = /<(hyperlinks|printOptions|pageMargins|pageSetup|headerFooter|ignoredErrors|drawing|legacyDrawing|tableParts)\b|<\/worksheet>/

const escapeXml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function listXml(lists: DropdownList[]): string {
  const items = lists.map(l =>
    `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${l.ref}">` +
    `<formula1>${escapeXml(l.source)}</formula1></dataValidation>`)
  return `<dataValidations count="${lists.length}">${items.join('')}</dataValidations>`
}

/** `perSheet[i]` are the lists of the i-th sheet of the workbook `bytes`. */
export function addDropdowns(XLSX: typeof import('xlsx'), bytes: Uint8Array, perSheet: (DropdownList[] | undefined)[]): Uint8Array {
  const zip = XLSX.CFB.read(bytes, { type: 'array' })
  perSheet.forEach((lists, i) => {
    if (!lists?.length) return
    const entry = XLSX.CFB.find(zip, `Root Entry/xl/worksheets/sheet${i + 1}.xml`)
    if (!entry) throw new Error(`sheet ${i + 1} not found in the file`)
    const xml = new TextDecoder().decode(Uint8Array.from(entry.content as ArrayLike<number>))
    const changed = new TextEncoder().encode(xml.replace(AFTER, m => listXml(lists) + m))
    entry.content = changed as unknown as typeof entry.content
    entry.size = changed.length
  })
  return new Uint8Array(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }) as ArrayLike<number>)
}
