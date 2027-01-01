import { lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { useDashboardAccess } from './context/DashboardAccessContext'
import { useLocale } from './context/LocaleContext'
import { useSignedInProfileRole } from './hooks/useCanArrangeOversight'
import { pathForModule } from './modules/registry'
import { LoginPage } from './pages/LoginPage'
import { DashboardLayout, RequireModule } from './pages/DashboardLayout'
import { OversitePage } from './pages/OversitePage'
import { PlaceholderModulePage } from './pages/PlaceholderModulePage'

// Oversight (the start page) stays in the main bundle; other pages load when opened.
const OpenOrdersPage = lazy(() => import('./pages/OpenOrdersPage').then(m => ({ default: m.OpenOrdersPage })))
const OrdersMtdPage = lazy(() => import('./pages/OrdersMtdPage').then(m => ({ default: m.OrdersMtdPage })))
const SalesPage = lazy(() => import('./pages/SalesPage').then(m => ({ default: m.SalesPage })))
const StockPage = lazy(() => import('./pages/StockPage').then(m => ({ default: m.StockPage })))
const StockBrandPage = lazy(() => import('./pages/StockBrandPage').then(m => ({ default: m.StockBrandPage })))
const YearlyDataPage = lazy(() => import('./pages/rnd/YearlyDataPage').then(m => ({ default: m.YearlyDataPage })))
const YearDetailPage = lazy(() => import('./pages/rnd/YearDetailPage').then(m => ({ default: m.YearDetailPage })))
const ClientCardPage = lazy(() => import('./pages/rnd/ClientCardPage').then(m => ({ default: m.ClientCardPage })))
const ItemCardPage = lazy(() => import('./pages/rnd/ItemCardPage').then(m => ({ default: m.ItemCardPage })))
const StockHistoryPage = lazy(() => import('./pages/StockHistoryPage').then(m => ({ default: m.StockHistoryPage })))
const OrderRecoPage = lazy(() => import('./pages/rnd/OrderRecoPage').then(m => ({ default: m.OrderRecoPage })))
const SalesSpecificsPage = lazy(() => import('./pages/rnd/SalesSpecificsPage').then(m => ({ default: m.SalesSpecificsPage })))
const ImportCoverPage = lazy(() => import('./pages/rnd/ImportCoverPage').then(m => ({ default: m.ImportCoverPage })))
const ExpensesPage = lazy(() => import('./pages/expenses/ExpensesPage').then(m => ({ default: m.ExpensesPage })))
const BrandCardPage = lazy(() => import('./pages/rnd/BrandCardPage').then(m => ({ default: m.BrandCardPage })))
const ExpenseCardsPage = lazy(() => import('./pages/expenses/ExpenseCardsPage').then(m => ({ default: m.ExpenseCardsPage })))
const MonthlyDataPage = lazy(() => import('./pages/rnd/MonthlyDataPage').then(m => ({ default: m.MonthlyDataPage })))
const ItemsIndexPage = lazy(() => import('./pages/ItemsIndexPage').then(m => ({ default: m.ItemsIndexPage })))
const DeliveriesPage = lazy(() => import('./pages/operations/DeliveriesPage').then(m => ({ default: m.DeliveriesPage })))
const UsersPage = lazy(() => import('./pages/admin/UsersPage').then(m => ({ default: m.UsersPage })))
const ClassesPage = lazy(() => import('./pages/admin/ClassesPage').then(m => ({ default: m.ClassesPage })))
const ModulesPage = lazy(() => import('./pages/admin/ModulesPage').then(m => ({ default: m.ModulesPage })))
const ChainsPage = lazy(() => import('./pages/admin/ChainsPage').then(m => ({ default: m.ChainsPage })))
const HeldStockPage = lazy(() => import('./pages/admin/HeldStockPage').then(m => ({ default: m.HeldStockPage })))
const DataHealthPage = lazy(() => import('./pages/admin/DataHealthPage').then(m => ({ default: m.DataHealthPage })))
const ReturnReasonsPage = lazy(() => import('./pages/admin/tables/ReturnReasonsPage').then(m => ({ default: m.ReturnReasonsPage })))
const DataReportsPage = lazy(() => import('./pages/admin/tables/DataReportsPage').then(m => ({ default: m.DataReportsPage })))
const TimeReportsPage = lazy(() => import('./pages/admin/tables/TimeReportsPage').then(m => ({ default: m.TimeReportsPage })))
const AiExamplesPage = lazy(() => import('./pages/admin/tables/AiExamplesPage').then(m => ({ default: m.AiExamplesPage })))
const AiGlossaryPage = lazy(() => import('./pages/admin/tables/AiGlossaryPage').then(m => ({ default: m.AiGlossaryPage })))
const FlaggedClientsPage = lazy(() => import('./pages/admin/tables/FlaggedClientsPage').then(m => ({ default: m.FlaggedClientsPage })))
const AiUsagePage = lazy(() => import('./pages/admin/tables/AiUsagePage').then(m => ({ default: m.AiUsagePage })))
const AssistantPage = lazy(() => import('./pages/ai/AssistantPage').then(m => ({ default: m.AssistantPage })))
const AiSettingsPage = lazy(() => import('./pages/admin/ai/AiSettingsPage').then(m => ({ default: m.AiSettingsPage })))

function HomeRedirect() {
  const { access, loading } = useDashboardAccess()
  const { t } = useLocale()
  if (loading) return <p className="status-msg p-6">{t('common.loading')}</p>
  const path = access ? pathForModule(access.defaultModule) : '/oversite'
  return <Navigate to={path} replace />
}

function ProtectedApp() {
  const { session, loading, isSuperAdmin } = useAuth()
  const { role } = useSignedInProfileRole()
  const canManageUsers = isSuperAdmin || role === 'admin'
  const { t } = useLocale()
  const location = useLocation()
  if (loading) return <p className="status-msg p-6">{t('common.loading')}</p>
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />

  return (
    <Routes>
      <Route element={<DashboardLayout />}>
        <Route index element={<HomeRedirect />} />
        <Route path="oversite" element={<RequireModule moduleId="oversite"><OversitePage /></RequireModule>} />
        <Route path="sales" element={<RequireModule moduleId="sales_performance"><SalesPage /></RequireModule>} />
        <Route path="orders" element={<RequireModule moduleId="orders_mtd"><OrdersMtdPage /></RequireModule>} />
        <Route path="open-orders" element={<RequireModule moduleId="open_orders"><OpenOrdersPage /></RequireModule>} />
        <Route path="returns" element={<RequireModule moduleId="returns"><PlaceholderModulePage title="Returns" /></RequireModule>} />
        <Route path="debt" element={<RequireModule moduleId="debt"><PlaceholderModulePage title="Open Debt" /></RequireModule>} />
        <Route path="stock-alerts" element={<RequireModule moduleId="stock_alerts"><PlaceholderModulePage title="Stock Alerts" /></RequireModule>} />
        <Route path="stock" element={<RequireModule moduleId="stock"><StockPage /></RequireModule>} />
        <Route path="items" element={<RequireModule moduleId="items_index"><ItemsIndexPage page="index" /></RequireModule>} />
        <Route path="items/category-control" element={<RequireModule moduleId="items_index"><ItemsIndexPage page="control" /></RequireModule>} />
        <Route path="items/no-category" element={<RequireModule moduleId="items_index"><ItemsIndexPage page="nocat" /></RequireModule>} />
        <Route path="stock-brand" element={<RequireModule moduleId="stock_brand"><StockBrandPage /></RequireModule>} />
        <Route path="stock-history" element={<RequireModule moduleId="stock_history"><StockHistoryPage /></RequireModule>} />
        <Route path="rnd/monthly" element={<RequireModule moduleId="rnd_monthly"><MonthlyDataPage /></RequireModule>} />
        <Route path="rnd/yearly" element={<RequireModule moduleId="rnd_yearly"><YearlyDataPage /></RequireModule>} />
        <Route path="rnd/year" element={<RequireModule moduleId="rnd_year"><YearDetailPage /></RequireModule>} />
        <Route path="rnd/client" element={<RequireModule moduleId="rnd_client_card"><ClientCardPage /></RequireModule>} />
        <Route path="rnd/item" element={<RequireModule moduleId="rnd_item_card"><ItemCardPage /></RequireModule>} />
        <Route path="rnd/brand" element={<RequireModule moduleId="rnd_brand_card"><BrandCardPage /></RequireModule>} />
        <Route path="rnd/order-reco" element={<RequireModule moduleId="rnd_order_reco"><OrderRecoPage /></RequireModule>} />
        <Route path="rnd/import-cover" element={<RequireModule moduleId="rnd_import_cover"><ImportCoverPage /></RequireModule>} />
        <Route path="rnd/sales-specifics" element={<RequireModule moduleId="rnd_sales_specifics"><SalesSpecificsPage /></RequireModule>} />
        <Route path="export" element={<RequireModule moduleId="export"><PlaceholderModulePage title="Export" /></RequireModule>} />
        <Route path="operations/deliveries" element={<RequireModule moduleId="ops_deliveries"><DeliveriesPage /></RequireModule>} />
        {canManageUsers && <Route path="admin/users" element={<UsersPage />} />}
        {isSuperAdmin && <Route path="expenses/group" element={<ExpensesPage mode="group" />} />}
        {isSuperAdmin && <Route path="expenses/company" element={<ExpensesPage mode="company" />} />}
        {isSuperAdmin && <Route path="expenses/cards" element={<ExpenseCardsPage />} />}
        {isSuperAdmin && <Route path="admin/classes" element={<ClassesPage />} />}
        {isSuperAdmin && <Route path="admin/modules" element={<ModulesPage />} />}
        {isSuperAdmin && <Route path="admin/chains" element={<ChainsPage />} />}
        {canManageUsers && <Route path="admin/held-stock" element={<HeldStockPage />} />}
        {canManageUsers && <Route path="admin/data-health" element={<DataHealthPage />} />}
        {canManageUsers && <Route path="admin/tables/return-reasons" element={<ReturnReasonsPage />} />}
        {canManageUsers && <Route path="admin/tables/data-reports" element={<DataReportsPage />} />}
        {canManageUsers && <Route path="admin/tables/time-reports" element={<TimeReportsPage />} />}
        {canManageUsers && <Route path="admin/tables/flagged-clients" element={<FlaggedClientsPage />} />}
        {isSuperAdmin && <Route path="admin/tables/ai-usage" element={<AiUsagePage />} />}
        {isSuperAdmin && <Route path="admin/tables/ai-glossary" element={<AiGlossaryPage />} />}
        {isSuperAdmin && <Route path="admin/tables/ai-examples" element={<AiExamplesPage />} />}
        <Route path="assistant" element={<RequireModule moduleId="ai_assistant"><AssistantPage /></RequireModule>} />
        {isSuperAdmin && <Route path="admin/ai-settings" element={<AiSettingsPage />} />}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/*" element={<ProtectedApp />} />
      </Routes>
    </BrowserRouter>
  )
}
