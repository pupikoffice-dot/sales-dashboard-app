import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { useAuth } from '../context/AuthContext'
import { usePreview } from '../context/PreviewContext'
import { useLocale } from '../context/LocaleContext'
import { useDashboardAccess } from '../context/DashboardAccessContext'
import { useDashboardData } from '../hooks/useDashboardData'
import { useOversightArrange } from '../hooks/useOversightArrange'
import { useOversightLayout } from '../hooks/useOversightLayout'
import { OversightLayoutToggle, type OversightLayoutOption } from '../components/oversite/OversightLayoutToggle'
import { SalesAgentSuite } from '../components/oversite/salesManager/SalesAgentSuite'
import { SalesManagerSuite } from '../components/oversite/salesManager/SalesManagerSuite'
import { OversightHub } from '../components/oversite/hub/OversightHub'
import type { OversightLayoutPreference } from '../lib/oversightLayouts'
import { computeDebtAgentMatrix, computeDebtSummary, debtRowsForCompany } from '../lib/debtMetrics'
import { fmt, formatGeneratedDisplay } from '../lib/format'
import type { LogicalCompany } from '../types/dashboard'
import { DebtModal } from '../components/oversite/DebtModal'
import { DeliveryNotesModal } from '../components/oversite/DeliveryNotesModal'
import { MtdClientLedger } from '../components/oversite/MtdClientLedger'
import { OversiteDebtSummary } from '../components/oversite/OversiteDebtSummary'
import { OrdersTodayModal } from '../components/oversite/OrdersTodayModal'
import { StockAlertsPanel } from '../components/oversite/StockAlertsPanel'
import {
  OVERSITE_COMPANIES,
  computeAgentBreakdown,
  computeDelivery720Mtd,
  computeDelivery720MtdDocs,
  computeOpenOrders,
  computeOrdersMtd,
  computeOrdersMtdTop10,
  computeOrdersLast7DaysByAgent,
  computeOrdersToday,
  computeReturnsMtd,
  computeReturnsMtdTop10,
  computeSalesMtd,
  computeSalesMtdTop10,
  getOrdersMtdRows,
  getOrdersTodayRows,
  getOversiteDateContext,
  resolveOpenOrdersTag,
  resolveOrdersTag,
  topOpenOrdersByCash,
} from '../lib/oversiteMetrics'
import { OversiteAgentBreakdown } from '../components/oversite/OversiteAgentBreakdown'
import { OversiteOrdersLast7Days } from '../components/oversite/OversiteOrdersLast7Days'
import {
  OversiteReceipts,
  RECEIPTS_TEAM_AGENTS,
  sumAgentMonthly,
} from '../components/oversite/OversiteReceipts'
import { computeSalesForecast } from '../lib/salesForecast'
import { computeSupplierMonthlyMatrix } from '../lib/supplierMetrics'
import { getOversiteSourceFile, type OversiteSegment } from '../lib/oversiteSourceFiles'
import type { OversiteModuleId } from '../lib/oversiteModules'
import { canShowOversiteModule } from '../lib/oversiteModuleGate'
import { OversiteSuppliersMatrix } from '../components/oversite/OversiteSuppliersMatrix'
import { OversiteCollapsible } from '../components/oversite/OversiteCollapsible'
import { OversiteKpiRow, OversiteSection, SalesLyBars } from '../components/oversite/OversiteKpiRow'
import { OversiteOrdersByDocTable } from '../components/oversite/OversiteOrdersByDocTable'
import { OversiteTop10Table } from '../components/oversite/OversiteTop10Table'
import { OversightFlowCards } from '../components/oversite/OversightFlowCards'
import {
  ArrangeCardChrome,
  ArrangeHiddenTray,
  OversightArrangeBar,
} from '../components/oversite/OversightArrangeBar'
import { OversiteLegend } from '../components/oversite/OversiteLegend'
import { OversightGroupKpis } from '../components/oversite/OversightGroupKpis'
import { PeriodMeters } from '../components/oversite/PeriodMeters'
import { GROUP_METER_COMPANIES, METER_COMPANIES } from '../lib/periodMeters'
import { computeGroupKpis, groupTotalsColumns, salesLyToDate, showGroupTotalsStrip, type GroupKpiId } from '../lib/oversightGroupKpis'
import { OversightCompanyFilter } from '../components/oversite/OversightCompanyFilter'
import { OversightCompanyJump, companyAnchorId } from '../components/oversite/OversightCompanyJump'
import {
  readOversightCompanyFilter,
  writeOversightCompanyFilter,
} from '../lib/oversightCompanyFilter'
import { boardStyleAttrs } from '../lib/oversightClassLayout'
import { SmReceiptsReportModal } from '../components/oversite/salesManager/SmReceiptsReportModal'
import { fmtDatesInText } from '../lib/dates'

export function OversitePage() {
  const { t } = useLocale()
  // Honours the super-admin "View as user" preview.
  const { effectiveIsSuperAdmin: isSuperAdmin } = usePreview()
  const layout = useOversightLayout()

  if (layout.isLoading) {
    return <p className="status-msg">{t('common.loadingSalesData')}</p>
  }
  if (layout.display.mode === 'suite') {
    const toggle = layout.canToggle
      ? { active: layout.display.suiteId, options: layout.options, onSelect: layout.setPreference }
      : undefined
    if (layout.display.suiteId === 'hub') return <OversightHub layoutToggle={toggle} />
    if (layout.display.suiteId === 'sales_manager') {
      return <SalesManagerSuite layoutToggle={toggle} />
    }
    if (layout.display.suiteId === 'sales_agent') return <SalesAgentSuite />
  }

  return (
    <ClassicOversitePage
      isSuperAdmin={isSuperAdmin}
      layoutToggle={
        layout.canToggle
          ? { active: 'classic', options: layout.options, onSelect: layout.setPreference }
          : undefined
      }
    />
  )
}

/** Classic company-column Oversight layout (used when no suite grant). */
function ClassicOversitePage({
  isSuperAdmin,
  layoutToggle,
}: {
  isSuperAdmin: boolean
  layoutToggle?: { active: string; options?: OversightLayoutOption[]; onSelect: (p: OversightLayoutPreference) => void }
}) {
  const { t } = useLocale()
  const { session } = useAuth()
  const { access } = useDashboardAccess()
  // Use access-scoped `rows` from the hook (already memoised) — do not re-filter allRows.
  const {
    rows: companyRows, debtRows, debtLastUpdate, wmsStock, wmsNames, isLoading, error, data: dashboardData,
    loadedYears, loadYear,
  } = useDashboardData()
  const arrange = useOversightArrange('classic')
  const classicBoard = arrange.displayBoard
  const [debtModalCo, setDebtModalCo] = useState<LogicalCompany | null>(null)
  const [ordersModal, setOrdersModal] = useState<{
    company: LogicalCompany
    companyLabel: string
    ordersTag: string
    /** Drill-down scope: which agent's orders to list. */
    agent: string
  } | null>(null)
  const [receiptsModal, setReceiptsModal] = useState<{
    companyLabel: string
    company: LogicalCompany
  } | null>(null)
  const [deliveryModalCo, setDeliveryModalCo] = useState<LogicalCompany | null>(null)
  const closeDeliveryModal = useCallback(() => setDeliveryModalCo(null), [])

  const ctx = useMemo(() => getOversiteDateContext(), [])
  const companiesKey = access?.companies?.join(',') ?? ''
  const visibleCompanies = useMemo(
    () => OVERSITE_COMPANIES.filter(c => access?.companies.includes(c.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on companies identity
    [companiesKey],
  )

  const allowedCoIds = useMemo(() => visibleCompanies.map(c => c.id), [visibleCompanies])
  const userId = session?.user.id ?? ''
  const [selectedCos, setSelectedCos] = useState<Set<LogicalCompany>>(() =>
    readOversightCompanyFilter(userId, allowedCoIds),
  )

  useEffect(() => {
    setSelectedCos(readOversightCompanyFilter(userId, allowedCoIds))
  }, [userId, companiesKey, allowedCoIds])

  const displayedCompanies = useMemo(
    () => visibleCompanies.filter(c => selectedCos.has(c.id)),
    [visibleCompanies, selectedCos],
  )
  const groupMeterCos = useMemo(
    () => displayedCompanies.filter(c => GROUP_METER_COMPANIES.includes(c.id)),
    [displayedCompanies],
  )

  /** Per-company metrics — memoised so UI toggles (modals) do not re-scan all rows. */
  const companyColumns = useMemo(() => {
    return displayedCompanies.map(co => {
      const ordersTag = resolveOrdersTag(companyRows, co.ordersTag)
      const openOrdersTag = resolveOpenOrdersTag(companyRows, co.openOrdersTag)
      const ordersToday = computeOrdersToday(companyRows, ordersTag, ctx.todayStr)
      const ordersMtd = computeOrdersMtd(companyRows, ordersTag, ctx.monthStart, ctx.todayStr)
      const openOrders = computeOpenOrders(companyRows, openOrdersTag)
      const openOrdersTop10 = topOpenOrdersByCash(companyRows, openOrdersTag, 10)
      const delivery720Mtd = computeDelivery720Mtd(
        companyRows,
        co.delivery720Tag,
        ctx.monthStart,
        ctx.todayStr,
      )
      const delivery720MtdDocs = computeDelivery720MtdDocs(
        companyRows,
        co.delivery720Tag,
        ctx.monthStart,
        ctx.todayStr,
      )
      const salesMtd = computeSalesMtd(companyRows, co.id, ctx.curYear, ctx.curMonth)
      const salesLyToDateCash = salesLyToDate(
        companyRows, co.id, ctx.curYear, ctx.curMonth, Number(ctx.todayStr.slice(8, 10)),
      )
      const salesMtdCombinedCash = salesMtd.cash + delivery720Mtd.cash
      const salesMtdCombinedLyPct =
        salesMtd.lyCash > 0 ? ((salesMtdCombinedCash - salesMtd.lyCash) / salesMtd.lyCash) * 100 : null
      const ordersTop10 = computeOrdersMtdTop10(companyRows, ordersTag, ctx.monthStart, ctx.todayStr)
      const salesTop10 = computeSalesMtdTop10(companyRows, co.id, ctx.curYear, ctx.curMonth)
      const returnsMtd = computeReturnsMtd(companyRows, co.returnsTag, ctx.curYear, ctx.curMonth)
      const returnsTop10 = computeReturnsMtdTop10(companyRows, co.returnsTag, ctx.curYear, ctx.curMonth)
      const companyDebt = debtRowsForCompany(debtRows, co.id)
      const debtSummary = computeDebtSummary(companyDebt)
      const debtAgentMatrix = computeDebtAgentMatrix(companyDebt)
      const ordersTodayByAgent = computeAgentBreakdown(
        getOrdersTodayRows(companyRows, ordersTag, ctx.todayStr),
      )
      const ordersMtdByAgent = computeAgentBreakdown(
        getOrdersMtdRows(companyRows, ordersTag, ctx.monthStart, ctx.todayStr),
      )
      const debtUpdated = dashboardData?.debtFileDates?.[co.id] || debtLastUpdate
      const salesMtdRows = companyRows.filter(
        r =>
          r.company === co.id &&
          Number(r.year) === ctx.curYear &&
          Number(r.month) === ctx.curMonth,
      )
      const forecast = computeSalesForecast(companyRows, co.id, ctx)
      const supplierMatrix = computeSupplierMonthlyMatrix(companyRows, co.id, ctx)
      const ordersLast7 = computeOrdersLast7DaysByAgent(companyRows, ordersTag, ctx.todayStr)
      return {
        co,
        ordersTag,
        ordersToday,
        ordersMtd,
        openOrders,
        openOrdersTop10,
        delivery720Mtd,
        delivery720MtdDocs,
        salesMtd,
        salesLyToDate: salesLyToDateCash,
        salesMtdCombinedLyPct,
        ordersTop10,
        salesTop10,
        returnsMtd,
        returnsTop10,
        debtSummary,
        debtAgentMatrix,
        ordersTodayByAgent,
        ordersMtdByAgent,
        debtUpdated,
        salesMtdRows,
        forecast,
        supplierMatrix,
        ordersLast7,
      }
    })
  }, [displayedCompanies, companyRows, debtRows, ctx, dashboardData?.debtFileDates, debtLastUpdate])

  // The supplier table compares with the previous year; from January that reaches a year not downloaded at first open.
  const missingPrevYears = loadedYears === null
    ? ''
    : [...new Set(companyColumns.flatMap(c => c.supplierMatrix?.prevYears ?? []))]
        .filter(y => !loadedYears.includes(y))
        .join(',')
  useEffect(() => {
    if (missingPrevYears) for (const y of missingPrevYears.split(',')) void loadYear(Number(y))
  }, [missingPrevYears, loadYear])

  const deliveryModal = deliveryModalCo
    ? companyColumns.find(c => c.co.id === deliveryModalCo) ?? null
    : null

  if (isLoading) return <p className="status-msg">{t('common.loadingSalesData')}</p>
  if (error) return <p className="status-msg error">{(error as Error).message}</p>

  const fileUpdatedAt = formatGeneratedDisplay(dashboardData?.generated)

  // Per-segment source-file freshness (super-admin only): when that ERP file last synced.
  const syncTimes = dashboardData?.syncTimes ?? {}
  const segUpdated = (companyId: string, seg: string): string | undefined => {
    if (!isSuperAdmin) return undefined
    const iso = syncTimes[companyId]?.[seg]
    if (!iso) return undefined
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return undefined
    // Explicit DD/MM/YYYY HH:MM 24-hour format in the viewer's local timezone
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const year = d.getFullYear()
    const hours = String(d.getHours()).padStart(2, '0')
    const mins = String(d.getMinutes()).padStart(2, '0')
    const stamp = `${day}/${month}/${year} ${hours}:${mins}`
    return `${t('oversite.synced')}: ${stamp}`
  }

  // Source-file provenance tooltip (super-admin only): which raw ERP export a
  // section's numbers came from, so an admin can trace a figure back without
  // digging through the ETL.
  const srcFile = (companyId: LogicalCompany, segment: OversiteSegment): string | undefined =>
    isSuperAdmin ? getOversiteSourceFile(segment, companyId) : undefined

  // Per-user Oversight section visibility (admin-configurable). Super-admins
  // always see everything; everyone else is gated by their granted list.
  const showModule = (id: OversiteModuleId): boolean =>
    canShowOversiteModule(access, id, isSuperAdmin)

  // Group totals (bento row): same numbers as the columns, summed; a card shows only if its section may be seen.
  const GROUP_KPI_MODULE: Record<GroupKpiId, OversiteModuleId> = {
    salesMtd: 'salesMtd', ordersToday: 'ordersToday', ordersMtd: 'ordersMtd',
    openOrders: 'openOrders', debt: 'debt', returns: 'returns',
  }
  const groupKpis = computeGroupKpis(groupTotalsColumns(companyColumns), {
    show: id => showModule(GROUP_KPI_MODULE[id]),
    includeDeliveryNotes: showModule('deliveryNotes'),
  })
  const groupScope =
    displayedCompanies.length === 1 ? displayedCompanies[0].label : t('oversite.groupScope')

  return (
    <>
      <div className="ov-header">
        <div className="ov-header-row">
          <h2>🏠 {t('oversite.title')}</h2>
          <div className="ov-header-actions">
            <OversightCompanyFilter
              allowed={allowedCoIds}
              selected={selectedCos}
              onChange={next => {
                setSelectedCos(next)
                if (userId) writeOversightCompanyFilter(userId, next)
              }}
            />
            {layoutToggle ? <OversightLayoutToggle {...layoutToggle} /> : null}
            <OversightArrangeBar arrange={arrange} />
            <OversiteLegend />
          </div>
        </div>
        <div className="ov-sub">
          {t('oversite.today')}: <b>{ctx.todayDisp}</b>
          {fileUpdatedAt ? (
            <>
              {' '}
              · {t('oversite.fileUpdated')}: <b>{fileUpdatedAt}</b>
            </>
          ) : null}{' '}
          · {t('oversite.month')}: <b>{ctx.monthLbl}</b>
        </div>
        {arrange.arranging ? <ArrangeHiddenTray arrange={arrange} surface="classic" /> : null}
      </div>

      <OversightCompanyJump companies={displayedCompanies} />

      {visibleCompanies.length === 0 ? (
        <p className="ov-empty">{t('oversite.noCompanies')}</p>
      ) : displayedCompanies.length === 0 ? (
        <p className="ov-empty">{t('oversite.noCompaniesSelected')}</p>
      ) : (
        <>
        {showGroupTotalsStrip(isSuperAdmin) ? (
          <OversightGroupKpis kpis={groupKpis} scopeLabel={groupScope} monthLbl={ctx.monthLbl} />
        ) : null}
        {showGroupTotalsStrip(isSuperAdmin) && showModule('periodMeters') && groupMeterCos.length > 1 ? (
          <div className="pm-group">
            <div className="pm-group-lbl">{groupMeterCos.map(c => c.label).join(' + ')}</div>
            <PeriodMeters rows={companyRows} companies={groupMeterCos.map(c => c.id)} todayStr={ctx.todayStr} />
          </div>
        ) : null}
        <div className={`ov-grid${displayedCompanies.length === 1 ? ' ov-grid--single-co' : ''}`}>
          {companyColumns.map(
            ({
              co,
              ordersTag,
              ordersToday,
              ordersMtd,
              openOrders,
              openOrdersTop10,
              delivery720Mtd,
              salesMtd,
              salesMtdCombinedLyPct,
              ordersTop10,
              salesTop10,
              returnsMtd,
              returnsTop10,
              debtSummary,
              debtAgentMatrix,
              ordersTodayByAgent,
              ordersMtdByAgent,
              debtUpdated,
              salesMtdRows,
              forecast,
              supplierMatrix,
              ordersLast7,
            }, coIdx) => {
            const multiCo = displayedCompanies.length > 1
            const secondCo = multiCo && coIdx === 1
            const useSavedLook = classicBoard != null
            const showDeliveryNotes = showModule('deliveryNotes')
            const sectionNodes: Record<string, ReactNode> = {}
            if (showModule('ordersToday')) {
              sectionNodes.ordersToday = (
                  <OversiteSection title={`📋 ${t('oversite.ordersToday')}`} updatedAt={segUpdated(co.id, 'orders')} sourceFile={srcFile(co.id, 'ordersToday')}>
                    <OversiteKpiRow
                      kpis={[
                        { label: t('oversite.clients'), value: String(ordersToday.clients) },
                        { label: t('oversite.qty'), value: fmt(ordersToday.qty) },
                        { label: t('oversite.cash'), value: fmt(ordersToday.cash), tone: 'grn' },
                      ]}
                    />
                    <OversiteAgentBreakdown
                      rows={ordersTodayByAgent}
                      onAgentClick={agent =>
                        setOrdersModal({ company: co.id, companyLabel: co.label, ordersTag, agent })
                      }
                    />
                    <OversiteOrdersLast7Days data={ordersLast7} />
                  </OversiteSection>
              )
            }
            if (showModule('ordersMtd')) {
              sectionNodes.ordersMtd = (
                  <OversiteSection title={`📋 ${t('oversite.ordersMtd', { month: ctx.monthLbl })}`} updatedAt={segUpdated(co.id, 'orders')} sourceFile={srcFile(co.id, 'ordersMtd')}>
                    <OversiteKpiRow
                      kpis={[
                        { label: t('oversite.clients'), value: String(ordersMtd.clients) },
                        { label: t('oversite.qty'), value: fmt(ordersMtd.qty) },
                        { label: t('oversite.cash'), value: fmt(ordersMtd.cash), tone: 'grn' },
                      ]}
                    />
                    <OversiteAgentBreakdown rows={ordersMtdByAgent} />
                    <OversiteCollapsible label={`📦 ${t('oversite.top10Orders')} ▾`}>
                      <OversiteTop10Table
                        items={ordersTop10}
                        emptyLabel={t('oversite.noOrderItems')}
                        showSku
                      />
                    </OversiteCollapsible>
                  </OversiteSection>
              )
            }
            if (showModule('openOrders')) {
              sectionNodes.openOrders = (
                  <OversiteSection title={`📋 ${t('oversite.openOrders')}`} updatedAt={segUpdated(co.id, 'openorders')} sourceFile={srcFile(co.id, 'openOrders')}>
                    <OversiteKpiRow
                      kpis={[
                        { label: t('oversite.clients'), value: String(openOrders.clients) },
                        { label: t('oversite.qty'), value: fmt(openOrders.qty) },
                        { label: t('oversite.cash'), value: fmt(openOrders.cash), tone: 'grn' },
                      ]}
                    />
                    <OversiteCollapsible label={`📦 ${t('oversite.top10OpenOrders')} ▾`}>
                      <p className="sm-report-hint">{t('sm.openOrders.top10Hint')}</p>
                      <OversiteOrdersByDocTable
                        orders={openOrdersTop10}
                        emptyLabel={t('oversite.noOpenOrders')}
                        showFooterTotal
                      />
                    </OversiteCollapsible>
                  </OversiteSection>
              )
            }
            if (showModule('salesMtd')) {
              sectionNodes.salesMtd = (
                  <OversiteSection title={`💰 ${t('oversite.salesMtd', { month: ctx.monthLbl })}`} updatedAt={segUpdated(co.id, 'sales')} sourceFile={srcFile(co.id, 'salesMtd')}>
                    <OversiteKpiRow
                      kpis={[
                        { label: t('oversite.cash'), value: fmt(salesMtd.cash), tone: 'grn' },
                        { label: t('oversite.qty'), value: fmt(salesMtd.qty) },
                      ]}
                    />
                    <SalesLyBars
                      monthLbl={ctx.monthLbl}
                      lyMonthLbl={ctx.lyMonthLbl}
                      cash={salesMtd.cash}
                      deliveryCash={showDeliveryNotes ? delivery720Mtd.cash : 0}
                      openOrdersCash={openOrders.cash}
                      lyCash={salesMtd.lyCash}
                      lyChangeCashPct={
                        showDeliveryNotes ? salesMtdCombinedLyPct : salesMtd.lyChangeCashPct
                      }
                      withOpenOrdersLbl={t('oversite.salesMtdWithOpenOrders')}
                      forecastCash={forecast?.projected}
                      forecastLbl={`🔮 ${t('oversite.projected')}`}
                      forecastTitle={
                        forecast
                          ? t('oversite.projectedTitle', { months: String(forecast.monthsUsed) })
                          : undefined
                      }
                    />
                    {showDeliveryNotes ? (
                      <button
                        type="button"
                        className="ov-toggle-btn"
                        aria-haspopup="dialog"
                        onClick={() => setDeliveryModalCo(co.id)}
                      >
                        📄 {t('oversite.deliveryNotes')} · {fmt(delivery720Mtd.cash)}
                      </button>
                    ) : null}
                    <MtdClientLedger company={co.id} />
                  </OversiteSection>
              )
            }
            if (showModule('topItems')) {
              sectionNodes.topItems = (
                  <OversiteSection title={`🏆 ${t('oversite.top10Items')}`} updatedAt={segUpdated(co.id, 'sales')} sourceFile={srcFile(co.id, 'topItems')}>
                    <OversiteTop10Table
                      items={salesTop10}
                      emptyLabel={t('oversite.noSales')}
                      showSku
                      detailRows={salesMtdRows}
                    />
                  </OversiteSection>
              )
            }
            if (showModule('suppliers')) {
              sectionNodes.suppliers = (
                  <OversiteSection title={`🏭 ${t('oversite.supplierMonthly')}`} updatedAt={segUpdated(co.id, 'sales')} sourceFile={srcFile(co.id, 'suppliers')}>
                    <OversiteSuppliersMatrix
                      matrix={supplierMatrix}
                      prevReady={loadedYears === null || !!supplierMatrix?.prevYears.every(y => loadedYears.includes(y))}
                    />
                  </OversiteSection>
              )
            }
            if (showModule('returns')) {
              sectionNodes.returns = (
                  <OversiteSection title={`↩️ ${t('oversite.returnsMtd')}`} updatedAt={segUpdated(co.id, 'returns')} sourceFile={srcFile(co.id, 'returns')}>
                    <OversiteKpiRow
                      kpis={[
                        { label: t('oversite.cash'), value: fmt(returnsMtd.cash), tone: 'amber' },
                        { label: t('oversite.qty'), value: fmt(returnsMtd.qty) },
                      ]}
                    />
                    <OversiteCollapsible label={`↩️ ${t('oversite.top10Returns')} ▾`}>
                      <OversiteTop10Table items={returnsTop10} emptyLabel={t('oversite.noReturns')} showSku />
                    </OversiteCollapsible>
                  </OversiteSection>
              )
            }
            if (showModule('debt')) {
              sectionNodes.debt = (
                  <OversiteSection
                    title={`💳 ${t('oversite.openDebt')}${debtUpdated ? ` · ${t('oversite.lastUpdate')}: ${fmtDatesInText(debtUpdated)}` : ''}`}
                    updatedAt={segUpdated(co.id, 'debt')}
                    sourceFile={srcFile(co.id, 'debt')}
                  >
                    <OversiteDebtSummary
                      summary={debtSummary}
                      agentMatrix={debtAgentMatrix}
                      onOpenReport={() => setDebtModalCo(co.id)}
                    />
                  </OversiteSection>
              )
            }
            if (
              showModule('receipts') &&
              dashboardData?.receiptsMonthly?.[co.id] &&
              Object.keys(dashboardData.receiptsMonthly[co.id]).length > 0
            ) {
              sectionNodes.receipts = (
                    <OversiteSection title={`🧾 ${t('oversite.receipts')}`} sourceFile={srcFile(co.id, 'receipts')}>
                      <OversiteReceipts monthly={dashboardData.receiptsMonthly[co.id]} />
                      {(() => {
                        const teamAgents = RECEIPTS_TEAM_AGENTS[co.id]
                        if (!teamAgents) return null
                        const agentMaps = dashboardData?.receiptsMonthlyByAgent?.[co.id]
                        const teamMonthly = sumAgentMonthly(agentMaps, teamAgents)
                        if (Object.keys(teamMonthly).length === 0) return null
                        return (
                          <>
                            <h4 className="ov-receipts-subtitle">
                              {t('oversite.receiptsTeam')} {teamAgents.join(', ')}
                            </h4>
                            <OversiteReceipts
                              monthly={teamMonthly}
                              byAgent={agentMaps}
                              agents={teamAgents}
                            />
                          </>
                        )
                      })()}
                      <button
                        type="button"
                        className="ov-debt-btn"
                        style={{ marginTop: 10 }}
                        onClick={() => setReceiptsModal({ company: co.id, companyLabel: co.label })}
                      >
                        📋 {t('sm.cube.fullReport')}
                      </button>
                    </OversiteSection>
              )
            }
            if (showModule('stockAlerts')) {
              sectionNodes.stockAlerts = (
                  <StockAlertsPanel
                    company={co.id}
                    companyRows={companyRows}
                    wmsStock={wmsStock}
                    wmsNames={wmsNames}
                    sourceFile={srcFile(co.id, 'stockAlerts')}
                  />
              )
            }
            return (
              <div
                key={co.id}
                id={companyAnchorId(co.id)}
                className={`ov-col${useSavedLook ? ' ov-col--flow' : displayedCompanies.length === 1 ? ' ov-col--sections-grid' : ''}${multiCo ? ' ov-col--accented' : ''}${secondCo ? ' ov-col--alt' : ''}`}
                style={multiCo ? ({ ['--co-accent' as string]: co.accentColor } as CSSProperties) : undefined}
                {...(useSavedLook ? boardStyleAttrs(classicBoard.style) : {})}
              >
                <div className="ov-col-hdr">
                  {co.label}
                </div>
                {showModule('periodMeters') && METER_COMPANIES.includes(co.id) ? (
                  <PeriodMeters rows={companyRows} companies={[co.id]} todayStr={ctx.todayStr} />
                ) : null}
                {useSavedLook ? (
                  <OversightFlowCards
                    board={classicBoard}
                    nodes={sectionNodes}
                    wrapNode={
                      arrange.arranging
                        ? (id, node) => (
                            <ArrangeCardChrome arrange={arrange} cardId={id}>
                              {node}
                            </ArrangeCardChrome>
                          )
                        : undefined
                    }
                  />
                ) : (
                  <>
                    {sectionNodes.ordersToday}
                    {sectionNodes.ordersMtd}
                    {sectionNodes.openOrders}
                    {sectionNodes.salesMtd}
                    {sectionNodes.topItems}
                    {sectionNodes.suppliers}
                    {sectionNodes.returns}
                    {sectionNodes.debt}
                    {sectionNodes.receipts}
                    {sectionNodes.stockAlerts}
                  </>
                )}
              </div>
            )
          })}
        </div>
        </>
      )}

      {debtModalCo && (
        <DebtModal
          company={debtModalCo}
          debtData={debtRowsForCompany(debtRows, debtModalCo)}
          debtLastUpdate={dashboardData?.debtFileDates?.[debtModalCo] || debtLastUpdate}
          onClose={() => setDebtModalCo(null)}
        />
      )}

      {ordersModal && (
        <OrdersTodayModal
          company={ordersModal.company}
          companyLabel={ordersModal.companyLabel}
          ordersTag={ordersModal.ordersTag}
          companyRows={companyRows}
          todayStr={ctx.todayStr}
          todayDisp={ctx.todayDisp}
          agent={ordersModal.agent}
          onClose={() => setOrdersModal(null)}
        />
      )}

      {receiptsModal && (
        <SmReceiptsReportModal
          title={`${t('oversite.receipts')} — ${receiptsModal.companyLabel}`}
          company={receiptsModal.company}
          agents={RECEIPTS_TEAM_AGENTS[receiptsModal.company] ?? null}
          onClose={() => setReceiptsModal(null)}
        />
      )}

      {deliveryModal && (
        <DeliveryNotesModal
          title={`${deliveryModal.co.label} — ${t('oversite.deliveryNotes')}`}
          metrics={deliveryModal.delivery720Mtd}
          docs={deliveryModal.delivery720MtdDocs}
          onClose={closeDeliveryModal}
        />
      )}
    </>
  )
}
