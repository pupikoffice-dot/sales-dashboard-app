// Retired 2026-12-08 (owner approved): the old mobile/admin chat read data with the server key
// and had no per-client permission check. It is replaced by the dashboard AI assistant
// (supabase/functions/ai-admin and, from stage 3, ai-assistant). The original code is in git history
// before this date. This stub is what is deployed on production (version 28).
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, PATCH, OPTIONS',
}
Deno.serve((req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  return new Response(
    JSON.stringify({ error: 'retired', reply: 'The chat assistant has been retired. / העוזר הוסר משימוש.' }),
    { status: 410, headers: { ...cors, 'Content-Type': 'application/json' } },
  )
})
