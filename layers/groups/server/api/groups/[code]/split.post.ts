import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../shared/app/utils/zod'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { loadGroup, memberOf, notFound, bump, linkedCompany } from '../../../utils/groupData'
import { getAdminDB } from '~~/server/utils/db-admin'
import { BookingError } from '../../../../../booking/server/utils/submitBooking'
import { changeShare, payerFor, previewSplit, startSplit } from '../../../../../booking/server/utils/splitPayment'
import { nudgePayers } from '../../../../../booking/server/utils/splitReminders'
import { groupPlan } from '~~/server/database/schema'
import { eq } from 'drizzle-orm'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { checkBudget } from '../../../../shared/utils/groupMoney'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { COMPANY_LIMITS, COMPANY_RULES } from '../../../../../booking/shared/utils/companyRules'

const ID = z.string().uuid()
const body = z.discriminatedUnion('do', [
  z.object({ do: z.enum(['preview', 'start']), method: z.enum(['equal', 'choices', 'custom', 'allowance']), members: z.array(ID).max(199), amounts: z.array(z.number().int().min(0).max(100_000_000)).max(200).optional(), expect: z.array(z.number().int().min(0).max(100_000_000)).max(200).optional() }),
  z.object({ do: z.literal('cover'), payer: z.number().int().min(2).max(200) }),
  z.object({ do: z.literal('drop'), payer: z.number().int().min(2).max(200) }),
  z.object({ do: z.literal('remind'), payer: z.union([z.number().int().min(1).max(200), z.literal('all')]) }),
  z.object({ do: z.literal('amounts'), show: z.boolean() }),
  z.object({ do: z.literal('budget'), clear: z.boolean().optional(), company: z.string().max(200).optional(), perPersonPesewas: z.number().int().nullable().optional(), totalPesewas: z.number().int().nullable().optional() })
])

/**
 * POST /api/groups/:code/split — split payment on the group's booking
 * (#101, D177, D178), by the member's token in `x-group-member`. A one-way
 * door (money, D88): no amount a person sends is charged; every share is
 * worked out on the server from the booking.
 * - Organisers: `preview` the shares for a method (equal, by what each joins,
 *   or custom amounts in pesewas that must add up to the total) and the
 *   members who pay; `start`, with the shares the preview showed (`expect`;
 *   409 if they've changed since), saves them, adds each as a payer and holds the
 *   places until the deadline; `cover` a payer's unpaid share (it moves to
 *   the organiser who booked); `drop` a payer who hasn't paid (their share
 *   goes to the others).
 * - Organisers `remind` one payer (by number) or everyone with something due
 *   (`all`) now, by WhatsApp or SMS, and email, through the outbox, each payer at most once
 *   every six hours (#102, D218); and show everyone's `amounts` to the whole
 *   group, or keep them to the organisers (the default, D217).
 * - Organisers set the team's `budget` (#103, D219): the company's name and
 *   an allowance per person or a budget for the whole team; `clear` takes it
 *   off. Once the host links the trip to a company record, the name sent is
 *   ignored: the record's shows (#614, D253). Splitting by `allowance` then has the company pay up to it for each
 *   person, and each person pay anything over it.
 * - A payer may `drop` themselves before paying ("I can't pay").
 * No token: 401; a member doing an organiser's move: 403; a refused change
 * says why (409). 20 a minute per member, 60 per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-split-ip:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const me = await memberOf(event, g.id)
  if (!me) throw createError({ statusCode: 401, statusMessage: 'Join the plan first.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'I didn\'t understand that.' })
  if (!allowRequest(`group-split:${me.id}`, 20, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  const a = parsed.data
  setHeader(event, 'cache-control', 'no-store')
  // Taking yourself out is yours to do; everything else is the organisers'
  const mine = a.do === 'drop' ? await payerFor(g.id, me.id) : null
  const self = a.do === 'drop' && mine?.payer.number === a.payer
  if (me.role !== 'organiser' && !self) throw createError({ statusCode: 403, statusMessage: 'Only the organisers can do that.' })
  // On a team budget a share is the person's own choices beyond the allowance (#103, D219): dropping it would hand it to the company
  if (self && mine?.booking.teamBudget && me.role !== 'organiser') throw createError({ statusCode: 409, statusMessage: 'Your share is what you chose beyond the company\'s allowance, so it\'s yours to pay. Ask an organiser if you can\'t.' })
  try {
    if (a.do === 'preview') return await previewSplit(g.id, { method: a.method, members: a.members, amounts: a.amounts })
    if (a.do === 'start') {
      const r = await startSplit(g.id, { method: a.method, members: a.members, amounts: a.amounts, expect: a.expect }, me.id)
      await bump(getAdminDB(), g.id)
      return { ok: true, deadline: r.deadline.toISOString() }
    }
    if (a.do === 'remind') return { ok: true, ...(await nudgePayers(g.id, a.payer, { id: me.id, firstName: me.firstName })) }
    if (a.do === 'budget') {
      // A trip the host linked to a company record keeps the name the organisers typed (it comes back if the link is taken off); the record's shows (#614, D253)
      const linked = a.clear ? null : await linkedCompany(g.id)
      // Linked: only the amount is checked (a record's name may hold what a typed one can't, like digits)
      // System → Bookings' bounds (#663) for a new amount; the amount already set (or copied from the company's allowance) is kept, inside the database's limits (#687)
      const sameAmount = !!g.budget && (g.budget.perPersonPesewas ?? null) === (a.perPersonPesewas ?? null) && (g.budget.totalPesewas ?? null) === (a.totalPesewas ?? null)
      const checked = a.clear ? null : checkBudget({ company: linked ? 'Linked company' : (a.company ?? ''), perPersonPesewas: a.perPersonPesewas, totalPesewas: a.totalPesewas }, sameAmount ? COMPANY_LIMITS : await rulesNow(COMPANY_RULES))
      const c = checked && 'budget' in checked && linked ? { budget: { ...checked.budget, company: g.budget?.company ?? linked.slice(0, 60) } } : checked
      if (c && 'error' in c) throw createError({ statusCode: 400, statusMessage: c.error })
      await getAdminDB().update(groupPlan).set({ budget: c ? c.budget : null }).where(eq(groupPlan.id, g.id))
      await bump(getAdminDB(), g.id)
      await logAuditEvent({ category: 'group', action: c ? 'group.budget_set' : 'group.budget_cleared', targetType: 'group_plan', targetId: g.id, details: JSON.stringify(c ? { perPersonPesewas: c.budget.perPersonPesewas, totalPesewas: c.budget.totalPesewas } : {}) })
      return { ok: true }
    }
    if (a.do === 'amounts') {
      await getAdminDB().update(groupPlan).set({ showAmounts: a.show }).where(eq(groupPlan.id, g.id))
      await bump(getAdminDB(), g.id)
      return { ok: true }
    }
    await changeShare(g.id, a.payer, a.do)
    await bump(getAdminDB(), g.id)
    return { ok: true }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
