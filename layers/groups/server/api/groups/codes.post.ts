import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { whatsappOn } from '~~/server/utils/whatsapp'
import { GROUP_CODE } from '../../../shared/utils/groupPlan'
import { groupPhone, joinCodeOn, loadGroup, phoneKey, isGuestOfHonour, sendJoinCode } from '../../utils/groupData'

/** Codes an hour for a trip open to join, or a plan people ask to join: from one address (a shared connection), and for the whole trip */
const OPEN_CODES_AN_ADDRESS = 40
const OPEN_CODES_A_TRIP = 120

/**
 * POST /api/groups/codes — public (#99, D161). Sends a 6-digit code to a
 * Ghana mobile, by WhatsApp when it is on (#715) and by text otherwise, before someone starts or joins a group plan: { phone, group }
 * to join (the link's code) or { phone, theme } to start (the occasion's
 * slug). The text names the occasion from the database, never words from
 * the request. Only while NUXT_GROUP_JOIN_CODE is on. 5 an hour per address
 * (more for a trip a tour organiser opened, #892, and a plan people ask to join, #1130: a church or a school shares
 * one address, so the trip has a limit of its own too)
 * and 3 an hour per number; the number is never logged or echoed. Answers
 * { sent: true, whatsapp } (whether to look there too), or { sent: false, why } where why is `off` or `not_ghana`
 * (no code is needed then) or the outbox's reason (held, not_configured,
 * failed). The limits come first. The guest of honour's number, for a
 * surprise plan that names it, gets { sent: true } and no text, so the answer
 * gives nothing away; a surprise plan's text doesn't name the occasion (D180).
 */
export default defineEventHandler(async (event) => {
  if (!joinCodeOn()) return { sent: false, why: 'off' }
  const body = await readBody<{ phone?: unknown, group?: unknown, theme?: unknown }>(event).catch(() => null)
  const phone = groupPhone(body?.phone)
  if (!phone) throw createError({ statusCode: 400, statusMessage: 'Give a phone number, like 024 555 0199.' })
  const key = createHash('sha256').update(phone).digest('hex').slice(0, 16)
  if (!allowRequest(`group-code-try:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const g = typeof body?.group === 'string' && GROUP_CODE.test(body.group) ? await loadGroup(body.group) : null
  // A trip people take places on, or a plan people ask to join (#1130): its link may be anywhere
  const opened = !!g && (!!g.openedAt || g.joinBy === 'ask')
  const spent = opened ? !allowRequest(`group-code-open-ip:${clientIp(event)}`, OPEN_CODES_AN_ADDRESS, 3_600_000) || !allowRequest(`group-code-open:${g!.id}`, OPEN_CODES_A_TRIP, 3_600_000) : !allowRequest(`group-code-ip:${clientIp(event)}`, 5, 3_600_000)
  if (spent || !allowRequest(`group-code-phone:${key}`, 3, 3_600_000)) {
    throw createError({ statusCode: 429, statusMessage: 'That\'s a lot of codes. Wait a while, then try again.' })
  }
  setHeader(event, 'cache-control', 'no-store')
  // The guest of honour's number gets no code to a surprise plan (D180), and the answer looks like any other: nothing says why
  if (g && isGuestOfHonour(g, phoneKey(phone))) return { sent: true, whatsapp: whatsappOn() }
  const slug = g
    ? g.themeSlug
    : typeof body?.theme === 'string' && /^[a-z0-9-]{2,60}$/.test(body.theme) ? body.theme : null
  const [t] = slug ? await getAdminDB().select({ name: theme.name }).from(theme).where(eq(theme.slug, slug)).limit(1) : []
  if (!t) throw createError({ statusCode: 400, statusMessage: 'Which plan is the code for?' })
  // A surprise plan's text doesn't name the occasion (D180)
  const r = await sendJoinCode(phone, g?.surprise ? null : t.name)
  // Where to look: the same for every number that gets this far, so it says nothing about one
  return r.sent ? { ...r, whatsapp: whatsappOn() } : r
})
