import { clientIp } from '~~/server/utils/rateLimit'
import { getAuthSession } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { agentBook } from '../../../utils/agentPath'

/**
 * POST /api/v1/bookings — public once booking opens, the agent path (#119,
 * D34, D85). Header `Idempotency-Key`; body: the quote request plus the
 * person's contact and `agent: { name }`. The rules are `agentBook()`, shared
 * with the MCP server's hold_and_get_payment_link (#120): priced again on the
 * server, places held for the hold time (System → Bookings), the terms agreed by the person on the
 * page in `paymentUrl`. Answers 201 (200 for a retry with the same key).
 * Until NUXT_PUBLIC_BOOKING_OPEN=true only a signed-in sys-admin may book.
 */
export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event).catch(() => null)
  const admin = !!session?.user && isSystemAdmin((session.user as { role?: string }).role)
  const body = await readBody(event).catch(() => null)
  try {
    const r = await agentBook({ raw: body, key: getHeader(event, 'idempotency-key') ?? '', ip: clientIp(event), admin }, geoSite(event).origin)
    setHeader(event, 'cache-control', 'no-store')
    setResponseStatus(event, r.created ? 201 : 200)
    return r.booking
  }
  catch (err) {
    if ((err as { statusCode?: number }).statusCode === 429) setResponseHeader(event, 'Retry-After', 60)
    throw err
  }
})
