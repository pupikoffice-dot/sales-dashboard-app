// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createTranslator } from '../../i18n'
import { parseCategoryControl } from '../../lib/categoryControl'
import { EMPTY_CATEGORY_RULES, parseCategoryRules } from '../../lib/categoryRules'
import { CategoryControlPanel } from './CategoryControlPanel'

const state = vi.hoisted(() => ({ previewing: false, rules: null as unknown, control: null as unknown }))

vi.mock('../../context/LocaleContext', () => ({ useLocale: () => ({ t: createTranslator('en'), locale: 'en' }) }))
vi.mock('../../context/DashboardAccessContext', () => ({ useDashboardAccess: () => ({ access: { companies: ['mt', 'pupik'] } }) }))
vi.mock('../../context/PreviewContext', () => ({ usePreview: () => ({ isPreviewing: state.previewing, effectiveIsSuperAdmin: true }) }))
vi.mock('../../lib/categoryControl', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/categoryControl')>()),
  fetchCategoryControl: async () => state.control,
}))
vi.mock('../../lib/categoryRules', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/categoryRules')>()),
  fetchCategoryRules: async () => state.rules,
}))

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLDivElement

async function mount(company: string) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <CategoryControlPanel company={company as 'mt'} searchQuery="" />
      </QueryClientProvider>,
    ),
  )
  await act(async () => {
    await new Promise(r => setTimeout(r, 20))
  })
}

const has = (text: string) => [...host.querySelectorAll('button')].some(b => b.textContent?.trim() === text)

beforeEach(() => {
  state.previewing = false
  state.control = parseCategoryControl({
    canWrite: true,
    canApprove: true,
    restore: [{ id: 1, co: 'pupik', sku: 'PUP-1' }, { id: 2, co: 'mt', sku: 'MT-OLD' }],
  })
  state.rules = parseCategoryRules({
    rulesCompanies: ['mt'],
    canWrite: true,
    canApprove: true,
    proposals: [{ id: 3, co: 'mt', sku: 'MT-NEW', name: 'x', wms: 30, code: '5', category: 'TOYS', from: 'BLOCKED' }],
  })
})
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
})

describe('CategoryControlPanel with rules companies', () => {
  it('shows the rules screen for a company that has rules', async () => {
    await mount('mt')
    expect(host.textContent).toContain('MT-NEW')
    expect(host.textContent).not.toContain('MT-OLD')
    expect(has('Approve')).toBe(true)
  })

  it('keeps the old tabs for all companies, without the rules company, and says where its lists are', async () => {
    await mount('all')
    expect(host.textContent).not.toContain('MT-OLD')
    expect(host.textContent).toContain('has its own screen')
  })

  it('says under all companies that a held batch waits on the other screen', async () => {
    state.control = parseCategoryControl({ canWrite: true, canApprove: true, held: [{ id: 7, co: 'mt', newRestores: 163, threshold: 35, status: 'held' }] })
    await mount('all')
    expect(host.textContent).toContain('held batch is waiting for approval there')
  })

  it('stays as before when no company has rules', async () => {
    state.rules = EMPTY_CATEGORY_RULES
    await mount('mt')
    expect(host.textContent).not.toContain('has its own screen')
    expect(host.textContent).not.toContain('Exemptions and pre-sale')
  })

  it('offers no change buttons while previewing, even as a super admin', async () => {
    state.previewing = true
    await mount('mt')
    expect(host.textContent).toContain('MT-NEW')
    expect(has('Approve')).toBe(false)
    expect(has('Reject')).toBe(false)
  })
})
