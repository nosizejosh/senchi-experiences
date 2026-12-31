import { eq } from 'drizzle-orm'
import { groupMember, groupPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { GROUP_RULES } from '../../../shared/utils/groupRules'
import { changeWishes } from '../../../shared/utils/groupPlan'
import { checkJoiner, checkPlan, endsOn, hashToken, logTag, newGroupCode, newMemberToken } from '../../utils/groupData'

/**
 * POST /api/groups — public (#99, D160). Shares the planner's plan with a
 * group: { plan, wishes?, joinBy?, firstName, phone, code? }. The plan is checked and priced
 * by the quote engine (never stored unchecked), and whoever starts it is its
 * first organiser. `code` is the SMS code while NUXT_GROUP_JOIN_CODE is on
 * (D161). `joinBy` is who can join, `link` or `ask` (#1130, D428); left out,
 * System → Groups and split payment's own. 10 an hour per address. Answers { code, token }: the link's code
 * and the organiser's token, which only their phone keeps. Never logs the
 * name or the number.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-new:${clientIp(event)}`, 10, 3_600_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many plans shared from here. Try again in an hour.' })
  }
  const body = await readBody<{ plan?: unknown, wishes?: unknown, firstName?: unknown, phone?: unknown, code?: unknown, joinBy?: unknown }>(event).catch(() => null)
  const plan = await checkPlan(body?.plan)
  const who = await checkJoiner(body)
  const joinBy = body?.joinBy === 'ask' || body?.joinBy === 'link' ? body.joinBy : (await rulesNow(GROUP_RULES)).joinBy
  const token = newMemberToken()
  const db = getAdminDB()
  let code = ''
  await db.transaction(async (tx) => {
    // 31^12 codes: a clash is near impossible, but never reuse one
    for (let i = 0; i < 5 && !code; i++) {
      const c = newGroupCode()
      const [g] = await tx.insert(groupPlan).values({ code: c, themeSlug: plan.theme, plan, onDate: plan.date, endsOn: endsOn(plan), joinBy }).onConflictDoNothing().returning({ id: groupPlan.id })
      if (!g) continue
      const [m] = await tx.insert(groupMember).values({ groupId: g.id, firstName: who.firstName, phone: who.phone, phoneChecked: who.checked, role: 'organiser', tokenHash: hashToken(token) }).returning({ id: groupMember.id })
      // What they would like from the host goes with the plan (#868, D377)
      const wishes = changeWishes(null, { add: body?.wishes }, m!.id)
      if (wishes) await tx.update(groupPlan).set({ wishes }).where(eq(groupPlan.id, g.id))
      code = c
    }
  })
  if (!code) throw createError({ statusCode: 503, statusMessage: 'I couldn\'t share the plan just now. Try again.' })
  console.log(`[groups] new group ${logTag(code)}: ${plan.stops.length} stops`)
  setResponseStatus(event, 201)
  setHeader(event, 'cache-control', 'no-store')
  return { code, token }
})
