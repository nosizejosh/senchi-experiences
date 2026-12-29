import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { and, desc, eq } from 'drizzle-orm'
import { payment } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { groupView, loadGroup, memberOf, moneyStamp, notFound } from '../../../utils/groupData'
import { askOf, asksFirst } from '../../../utils/groupAsks'
import { openStamp } from '../../../../../organisers/server/utils/openTrips'
import { payerFor, splitView } from '../../../../../booking/server/utils/splitPayment'
import { queueVerify } from '../../../../../booking/server/utils/paymentJobs'

/**
 * GET /api/groups/:code — public with the link's code (#99, D160). The
 * shared plan as the group sees it: the occasion, the day's stops at their
 * times with prices from the quote engine, first names (never phones), the
 * questions with who voted for what, comments and open suggestions. With the
 * member's token in `x-group-member` it also says who "me" is and my votes.
 * `?since=<version>` answers { same: true } when nothing has changed (for a
 * member, also `m`, the stamp of the group's booking and its shares, #101),
 * so an open page can look every 15 seconds cheaply (`o`, on a trip that was
 * open to join, how joining stood). `check=1` (back from
 * Paystack) asks the server to verify the member's open share. 240 a minute
 * per address.
 * On a plan people ask to join (#1130, D428) someone outside is given its day
 * and price alone, and, with the key of a phone that asked, what became of it.
 * Not indexed; nothing cached.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-read:${clientIp(event)}`, 240, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  const me = await memberOf(event, g.id)
  // Back from Paystack (#101): ask the server to check this member's open share with Paystack, as the booking page does
  if (me && getQuery(event).check === '1') {
    const mine = await payerFor(g.id, me.id)
    if (mine) {
      const [open] = await getAdminDB().select({ reference: payment.reference }).from(payment).where(and(eq(payment.payerId, mine.payer.id), eq(payment.status, 'initialized'))).orderBy(desc(payment.createdAt)).limit(1)
      if (open) await queueVerify(open.reference)
    }
  }
  const since = Number(getQuery(event).since)
  if (Number.isInteger(since) && since === g.version) {
    // Money moves without the plan changing: a member's page also compares the booking's stamp
    const stamp = me ? moneyStamp(await splitView(g.id, me.id)) : ''
    // Nor does a trip open to join closing on its last day, or its organiser being paused (#892)
    if (String(getQuery(event).m ?? '') === stamp && (!g.openedAt || String(getQuery(event).o ?? '') === await openStamp(g))) return { same: true, version: g.version }
  }
  return await groupView(g, me, me || !asksFirst(g) ? null : await askOf(event, g.id))
})
