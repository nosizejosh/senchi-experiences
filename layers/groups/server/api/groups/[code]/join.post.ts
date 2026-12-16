import { and, eq } from 'drizzle-orm'
import { groupMember } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { bump, checkJoiner, hashToken, loadGroup, newMemberToken, notFound } from '../../../utils/groupData'

/**
 * POST /api/groups/:code/join — public with the link's code (#99, D160,
 * D161). { firstName, phone, code? } joins the group as a member; `code` is
 * the SMS code while the switch is on. The same number joining again (a new
 * phone, a cleared browser) is the same member with a new token, and the old
 * token stops working: with the switch off, whoever types a member's number
 * takes their place, which is why the code is on by default. A member who
 * left comes back as a member. 20 an hour per address; 200 members at most.
 * Answers { token, memberId }.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-join:${clientIp(event)}`, 20, 3_600_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many tries from here. Try again in an hour.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const who = await checkJoiner(await readBody(event).catch(() => null))
  const token = newMemberToken()
  const db = getAdminDB()
  const memberId = await db.transaction(async (tx) => {
    const [had] = await tx.select({ id: groupMember.id, leftAt: groupMember.leftAt }).from(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.phone, who.phone))).limit(1)
    if (had) {
      await tx.update(groupMember).set({ firstName: who.firstName, tokenHash: hashToken(token), phoneChecked: who.checked, ...(had.leftAt ? { leftAt: null, role: 'member' } : {}) }).where(eq(groupMember.id, had.id))
      await bump(tx as never, g.id)
      return had.id
    }
    const count = await tx.$count(groupMember, eq(groupMember.groupId, g.id))
    if (count >= 200) throw createError({ statusCode: 409, statusMessage: 'This plan has 200 people in it already.' })
    const [m] = await tx.insert(groupMember).values({ groupId: g.id, firstName: who.firstName, phone: who.phone, phoneChecked: who.checked, role: 'member', tokenHash: hashToken(token) }).returning({ id: groupMember.id })
    await bump(tx as never, g.id)
    return m!.id
  })
  setHeader(event, 'cache-control', 'no-store')
  return { token, memberId }
})
