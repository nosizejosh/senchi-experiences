import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { getAdminDB } from '~~/server/utils/db-admin'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { cleanNote } from '../../../../shared/utils/groupRoster'
import { checkJoiner, groupPhone, isGuestOfHonour, loadGroup, newMemberToken, notFound, phoneKey, WRONG_CODE } from '../../../utils/groupData'
import { askToJoin, mayAsk } from '../../../utils/groupAsks'

/** Requests an hour from one address: a posted link is opened by many on one mobile network */
const ASKS_AN_ADDRESS = 60

/**
 * POST /api/groups/:code/ask — public with the link's code (#1130, D428).
 * { firstName, phone, code?, note? } asks to join a plan on Ask to join; `code`
 * is the SMS code while the switch is on (D161), `note` a line for the
 * organisers, with no links or numbers. Answers { token, in }: the key this
 * phone keeps, which becomes a member's once an organiser lets them in, and
 * whether the number was in the plan already (another phone: they are back in).
 * 409 when anyone with the link can join, nobody is left to answer, too many
 * are waiting or this number is waiting on too many plans; 403 for a number
 * the organisers said no to or took out, once its code is right, and for a
 * surprise's guest of honour, worded as a wrong code (D180). 60 an hour per
 * address. Never logs the name, the line or the number.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-ask:${clientIp(event)}`, ASKS_AN_ADDRESS, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries from here. Try again in an hour.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  const body = await readBody<{ firstName?: unknown, phone?: unknown, code?: unknown, note?: unknown }>(event).catch(() => null)
  const phone = groupPhone(body?.phone)
  if (phone && isGuestOfHonour(g, phoneKey(phone))) throw createError({ statusCode: 403, statusMessage: WRONG_CODE })
  const note = cleanNote(body?.note)
  if (note === false) throw createError({ statusCode: 400, statusMessage: 'Keep your line to 200 characters, with no links or phone numbers.' })
  // Before their code is used up
  await mayAsk(getAdminDB(), g)
  const who = await checkJoiner(body)
  const token = newMemberToken()
  const r = await askToJoin(g, { ...who, note }, token)
  setHeader(event, 'cache-control', 'no-store')
  return { token, in: r.in }
})
