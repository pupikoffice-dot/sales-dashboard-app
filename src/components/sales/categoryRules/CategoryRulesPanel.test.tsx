// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createTranslator } from '../../../i18n'
import { EMPTY_CATEGORY_RULES, INQUIRY_HEADERS, parseCategoryRules, type CategoryRules } from '../../../lib/categoryRules'
import type { CcHeld, CcHistory } from '../../../lib/categoryControl'
import { CategoryRulesPanel } from './CategoryRulesPanel'

const api = vi.hoisted(() => ({
  decideProposals: vi.fn(async () => ({ done: 1, skipped: 0 })),
  addKeep: vi.fn(async () => 1),
  removeKeep: vi.fn(async () => 1),
  uploadInquiry: vi.fn(async () => ({ accepted: 1, savedForLater: 0, rejected: [{ sku: 'BAD-1', code: '7', reason: 'unknown_number' }] })),
  downloadWorkbook: vi.fn(),
  readWorkbookRows: vi.fn(async (): Promise<unknown[][]> => []),
}))

vi.mock('../../../context/LocaleContext', () => ({ useLocale: () => ({ t: createTranslator('en'), locale: 'en' }) }))
vi.mock('../../../lib/categoryRules', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../lib/categoryRules')>()),
  decideProposals: api.decideProposals,
  addKeep: api.addKeep,
  removeKeep: api.removeKeep,
  uploadInquiry: api.uploadInquiry,
}))
vi.mock('../../../lib/spreadsheetExport', () => ({ downloadWorkbook: api.downloadWorkbook, readWorkbookRows: api.readWorkbookRows }))

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const sample = parseCategoryRules({
  rulesCompanies: ['mt'],
  canWrite: true,
  canApprove: true,
  stockSnapshot: '2026-12-28T06:00:00Z',
  update: [{ id: 1, co: 'mt', sku: 'UPD-1', name: 'Update me', wms: 12, code: '91', category: 'BLOCKED', source: 'low_stock' }],
  proposals: [{ id: 2, co: 'mt', sku: 'PRO-1', name: 'Suggest me', wms: 30, code: '5', category: 'TOYS', from: 'BLOCKED', source: 'history' }],
  removals: [{ id: 3, co: 'mt', sku: 'REM-1', name: 'Remove me', wms: 0, category: '', from: 'TOYS', source: 'no_stock' }],
  inquiry: [{ co: 'mt', sku: 'ASK-1', name: 'Ask me', wms: 25, oldCategory: 'OLD' }],
  numbers: [{ co: 'mt', code: '5', name: 'TOYS' }],
  keeps: [{ id: 9, co: 'mt', table: 'exemption', kind: 'both', match: 'prefix', value: 'DFZ' }],
})

const history: CcHistory[] = [
  { id: 4, co: 'mt', sku: 'HIS-1', name: 'Old one', action: 'RESTORE', from: null, to: 'TOYS', status: 'rejected', error: null, attempts: 0, origin: 'decision', at: null, decidedBy: null },
]
const held: CcHeld[] = [{ id: 7, co: 'mt', newFlags: 0, newRestores: 163, newRemovals: 28, threshold: 35, catalogItems: 714, status: 'held' }]

let root: Root | null = null
let host: HTMLDivElement

function mount(data: CategoryRules = sample, extra: Partial<Parameters<typeof CategoryRulesPanel>[0]> = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <CategoryRulesPanel company="mt" searchQuery="" data={data} history={history} held={[]} onChanged={() => {}} {...extra} />
      </QueryClientProvider>,
    ),
  )
}

const buttons = (text: string) => [...host.querySelectorAll('button')].filter(b => b.textContent?.includes(text))
const click = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(r => setTimeout(r, 0))
  })
}
const openTab = (name: string) => click([...host.querySelectorAll('[role="tab"]')].find(b => b.textContent?.startsWith(name))!)

beforeEach(() => {
  vi.clearAllMocks()
  window.confirm = () => true
})
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
})

describe('CategoryRulesPanel', () => {
  it('shows suggestions and the update list with the number to type, in tables that keep their header', () => {
    mount()
    expect(host.textContent).toContain('PRO-1')
    expect(host.textContent).toContain('UPD-1')
    expect(host.textContent).toContain('91')
    expect(host.textContent).toContain('Stock data: 28/12/2026')
    const tables = [...host.querySelectorAll('table')]
    expect(tables.length).toBe(2)
    for (const table of tables) {
      expect(table.parentElement!.classList.contains('tw')).toBe(true)
      expect(table.parentElement!.getAttribute('style')).toBeNull()
    }
  })

  it('approves one suggestion', async () => {
    mount()
    await click(buttons('Approve')[0])
    expect(api.decideProposals).toHaveBeenCalledWith('mt', [2], 'approve')
  })

  it('rejects a suggestion only after a confirmation', async () => {
    mount()
    const ask = vi.fn(() => false)
    window.confirm = ask
    await click(buttons('Reject')[0])
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('PRO-1'))
    expect(api.decideProposals).not.toHaveBeenCalled()
    window.confirm = () => true
    await click(buttons('Reject')[0])
    expect(api.decideProposals).toHaveBeenCalledWith('mt', [2], 'reject')
  })

  it('says that a prefix is the text before the first hyphen', async () => {
    mount()
    await openTab('Exemptions')
    expect(host.querySelector('form')!.textContent).toContain('Text before the first hyphen')
  })

  it('shows no change buttons to a viewer', async () => {
    mount({ ...sample, canWrite: false, canApprove: false })
    expect(buttons('Approve')).toHaveLength(0)
    expect(buttons('Reject')).toHaveLength(0)
    await openTab('Remove')
    expect(buttons('Keep')).toHaveLength(0)
    await openTab('Needs category')
    expect(host.querySelector('input[type="file"]')).toBeNull()
    await openTab('Exemptions')
    expect(host.querySelector('form')).toBeNull()
  })

  it('keeps an item from removal, as pre-sale or as an exemption', async () => {
    mount()
    await openTab('Remove')
    await click(buttons('Keep: pre-sale')[0])
    expect(api.addKeep).toHaveBeenLastCalledWith('mt', 'presale', 'item', 'REM-1', null)
    await click(buttons('Keep: exempt')[0])
    expect(api.addKeep).toHaveBeenLastCalledWith('mt', 'remove', 'item', 'REM-1', null)
  })

  it('lets a writer who is not an admin add only pre-sale', async () => {
    mount({ ...sample, canApprove: false })
    await openTab('Remove')
    expect(buttons('Keep: pre-sale')).toHaveLength(1)
    expect(buttons('Keep: exempt')).toHaveLength(0)
    await openTab('Exemptions')
    const kinds = [...host.querySelector('form select')!.querySelectorAll('option')].map(o => o.value)
    expect(kinds).toEqual(['presale'])
  })

  it('downloads the inquiry file and reports what an upload did', async () => {
    mount()
    await openTab('Needs category')
    expect(host.textContent).toContain('ASK-1')
    await click(buttons('Download')[0])
    const [sheets, file] = api.downloadWorkbook.mock.calls[0]
    expect(sheets.map((s: { name: string }) => s.name)).toEqual(['Needs category', 'Valid categories'])
    expect(file).toMatch(/^needs_category_mt_\d{4}-\d{2}-\d{2}\.xlsx$/)

    api.readWorkbookRows.mockResolvedValueOnce([[...INQUIRY_HEADERS], ['ASK-1', 'Ask me', 25, 'OLD', 5], ['BAD-1', '', 30, '', 7]])
    const input = host.querySelector('input[type="file"]') as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'back.xlsx')], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise(r => setTimeout(r, 0))
    })
    expect(api.uploadInquiry).toHaveBeenCalledWith('mt', [{ sku: 'ASK-1', code: '5' }, { sku: 'BAD-1', code: '7' }])
    expect(host.textContent).toContain('Accepted: 1')
    expect(host.textContent).toContain('BAD-1')
    expect(host.textContent).toContain('no category with this number')
  })

  it('warns about a file without the columns and sends nothing', async () => {
    mount()
    await openTab('Needs category')
    api.readWorkbookRows.mockResolvedValueOnce([['a', 'b']])
    const input = host.querySelector('input[type="file"]') as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'wrong.xlsx')], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise(r => setTimeout(r, 0))
    })
    expect(api.uploadInquiry).not.toHaveBeenCalled()
    expect(host.textContent).toContain('Category number')
  })

  it('lists rules and history, with rejected named', async () => {
    mount()
    await openTab('Exemptions')
    expect(host.textContent).toContain('DFZ')
    await openTab('History')
    expect(host.textContent).toContain('HIS-1')
    expect(host.textContent).toContain('Rejected')
  })

  it('shows a held batch with both counts', () => {
    mount(sample, { held })
    const banner = host.querySelector('[role="alert"]')!
    expect(banner.textContent).toContain('163')
    expect(banner.textContent).toContain('28')
  })

  it('copes with empty lists', () => {
    mount({ ...EMPTY_CATEGORY_RULES, rulesCompanies: ['mt'] })
    expect(host.querySelectorAll('table')).toHaveLength(0)
  })
})
