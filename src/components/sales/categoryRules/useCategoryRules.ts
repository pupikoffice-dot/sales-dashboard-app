import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useDashboardAccess } from '../../../context/DashboardAccessContext'
import { usePreview } from '../../../context/PreviewContext'
import { fetchCategoryRules, maskCategoryRulesForPreview } from '../../../lib/categoryRules'

export const CATEGORY_RULES_QUERY_KEY = ['category-rules']

/** The rules lists, masked for a previewed user. A database without the rules functions just yields no data. */
export function useCategoryRules() {
  const { access } = useDashboardAccess()
  const { isPreviewing, effectiveIsSuperAdmin } = usePreview()
  const q = useQuery({ queryKey: CATEGORY_RULES_QUERY_KEY, queryFn: fetchCategoryRules, staleTime: 5 * 60 * 1000, retry: 1 })
  const data = useMemo(
    () => (q.data && isPreviewing && !effectiveIsSuperAdmin && access ? maskCategoryRulesForPreview(q.data, access.companies) : q.data),
    [q.data, isPreviewing, effectiveIsSuperAdmin, access],
  )
  return { ...q, data }
}
