import { z } from 'zod'
import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess } from '../../../utils/hostCatalogue'
import { AI_NAMES, aiTotals, type ReportBooking } from '../../../../shared/utils/aiTraffic'

const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const query = z.object({ from: day, to: day })
  .refine(q => q.from <= q.to && Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`) <= 400 * 86_400_000)

/**
 * GET /api/host/:slug/assistants?from=&to= — Home's card for what AI
 * assistants bring this host (#409, D130): the bookings they made through the
 * API and the ones their links sent, made in these dates (Home's range), with
 * booked count and value. This host's bookings only; counts and totals, no
 * codes, names or contacts. The host's members, or a sys-admin.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give from and to as YYYY-MM-DD, at most 400 days apart' })
  const { from, to } = parsed.data
  const rows = (await getAdminDB().execute(sql`
    select '' as month, source, medium, created_via as "createdVia", agent_name as "agentName", status, total_pesewas as "totalPesewas"
    from booking
    where organization_id = ${access.org.id}
      and created_at >= ${new Date(`${from}T00:00:00Z`)} and created_at < ${dayAfter(to)}
      and (created_via = 'agent' or source is not null)`)).rows as unknown as ReportBooking[]
  setHeader(event, 'cache-control', 'private, no-store')
  return { from, to, names: AI_NAMES, ...aiTotals(rows) }
})
