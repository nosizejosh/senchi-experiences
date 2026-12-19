import { sql } from 'drizzle-orm'
import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { getAdminDB } from '~~/server/utils/db-admin'
import { flushAiCounts } from '../../../utils/countAi'
import { AI_NAMES, aiBookings, lastMonths, type ReportBooking } from '../../../../shared/utils/aiTraffic'

/**
 * GET /api/admin/ai-traffic?months=6 — sys-admins only (#122, D113). By month:
 * visits that came from AI assistants, calls to the public API by assistant,
 * and bookings assistants made or sent. Counts and booked totals only: no
 * booking codes, names, contacts, addresses or user agents.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const n = Math.min(12, Math.max(1, Number(getQuery(event).months) || 6))
  const months = lastMonths(n, new Date())
  // Calls are counted in memory and written once a minute (#414): write them now, so the page is up to date
  await flushAiCounts()
  const db = getAdminDB()
  const counts = (await db.execute(sql`
    select to_char(month, 'YYYY-MM-DD') as month, kind, client, count from ai_traffic
    where month >= ${months[0]}::date order by month`)).rows as Array<{ month: string, kind: string, client: string, count: number }>
  const bookings = (await db.execute(sql`
    select to_char(date_trunc('month', created_at at time zone 'UTC'), 'YYYY-MM-DD') as month,
      source, medium, created_via as "createdVia", agent_name as "agentName", status, total_pesewas as "totalPesewas"
    from booking
    where created_at >= ${months[0]}::date and (created_via = 'agent' or source is not null)`)).rows as unknown as ReportBooking[]
  setHeader(event, 'cache-control', 'no-store')
  return {
    months,
    names: AI_NAMES,
    visits: counts.filter(c => c.kind === 'visit').map(c => ({ month: c.month, who: c.client, count: Number(c.count) })),
    calls: counts.filter(c => c.kind === 'api' || c.kind === 'mcp').map(c => ({ month: c.month, kind: c.kind, who: c.client, count: Number(c.count) })),
    bookings: aiBookings(bookings)
  }
})
