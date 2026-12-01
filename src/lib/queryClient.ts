import { QueryClient } from '@tanstack/react-query'

// Shared instance so AuthContext can clear it on sign-out — without this, a
// second user signing in in the same tab (e.g. an admin testing an
// agent-scoped trial account) reuses the previous user's cached dashboard
// data until staleTime/gcTime expire, leaking their full-company data.
//
// Default freshness: 30 s. Queries that set their own staleTime (most of the report pages) are unaffected; the rest
// (admin editors, data-health lists) no longer refetch on every mount or tab focus within half a minute. Saving an
// edit still refreshes at once because mutations invalidate their queries, which ignores staleTime.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000 } },
})
