import { and, eq, isNull } from 'drizzle-orm'
import { groupMember, groupPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { bump, checkJoiner, groupPhone, hashToken, joinCodeOn, loadGroup, newMemberToken, notFound, phoneKey, refuseGuestOfHonour } from '../../../utils/groupData'

/**
 * POST /api/groups/:code/join — public with the link's code (#99, D160,
 * D161). { firstName, phone, code? } joins the group as a member; `code` is
 * the SMS code while the switch is on. The same number joining again (a new
 * phone, a cleared browser) is the same member with a new token, and the old
 * token stops working: with the switch off, whoever types a member's number
 * takes their place, which is why the code is on by default. Someone who left
 * joins again as someone new. A plan with no organiser left makes the next
 * joiner one. 20 an hour per address; 200 people in a plan at most. The
 * guest of honour's number can't join a surprise plan that names it (403).
 * Answers { token, memberId }.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-join:${clientIp(event)}`, 20, 3_600_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many tries from here. Try again in an hour.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const body = await readBody(event).catch(() => null)
  // The guest of honour's number can't join a surprise plan that names it (D180); asked before any code is used up
  const asked = groupPhone((body as { phone?: unknown } | null)?.phone)
  if (asked) refuseGuestOfHonour(g, phoneKey(asked))
  const who = await checkJoiner(body)
  const token = newMemberToken()
  const db = getAdminDB()
  const memberId = await db.transaction(async (tx) => {
    await tx.select({ id: groupPlan.id }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
    // Leaving clears the number, so a match is always someone still in the plan
    const [had] = await tx.select({ id: groupMember.id }).from(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.phone, who.phone), isNull(groupMember.leftAt))).limit(1)
    if (had) {
      // While the code is on, a number that can't be checked (outside Ghana) can't take over the member it already is
      if (joinCodeOn() && !who.checked) throw createError({ statusCode: 409, statusMessage: 'That number is already in this plan on another phone.' })
      await tx.update(groupMember).set({ firstName: who.firstName, tokenHash: hashToken(token), phoneChecked: who.checked }).where(eq(groupMember.id, had.id))
      await bump(tx as never, g.id)
      return had.id
    }
    const inPlan = await tx.$count(groupMember, and(eq(groupMember.groupId, g.id), isNull(groupMember.leftAt)))
    if (inPlan >= 200) throw createError({ statusCode: 409, statusMessage: 'This plan has 200 people in it already.' })
    // A plan whose organisers have all left gets one back: the next person to join (D160)
    const organisers = await tx.$count(groupMember, and(eq(groupMember.groupId, g.id), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt)))
    const [m] = await tx.insert(groupMember).values({ groupId: g.id, firstName: who.firstName, phone: who.phone, phoneChecked: who.checked, role: organisers ? 'member' : 'organiser', tokenHash: hashToken(token) }).returning({ id: groupMember.id })
    await bump(tx as never, g.id)
    return m!.id
  })
  setHeader(event, 'cache-control', 'no-store')
  return { token, memberId }
})
