import { and, eq, isNull } from 'drizzle-orm'
import { groupMember, groupPlan, groupTraveller } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { GROUP_CODE } from '../../../../shared/utils/groupPlan'
import { GROUP_RULES } from '../../../../shared/utils/groupRules'
import { bump, changeRosterIn, checkJoiner, groupPhone, hashToken, joinCodeOn, loadGroup, newMemberToken, notFound, phoneKey, isGuestOfHonour, WRONG_CODE } from '../../../utils/groupData'
import { ORGANISER_RULES } from '../../../../../organisers/shared/utils/organiserRules'
import { checkRoom, lockedTrip, mayJoin, partyOf } from '../../../../../organisers/server/utils/openTrips'
import { askOver, asksFirst, keptOut, NOT_FOR_YOU, NOT_FROM_HERE, SURPRISE_STARTED } from '../../../utils/groupAsks'
import { huntJoined } from '../../../../../trails/server/utils/huntPeople'

/** Tries an hour from one address to join a trip a tour organiser opened: a church or a school shares one (its codes: codes.post.ts) */
const OPEN_JOINS_AN_ADDRESS = 60

/**
 * POST /api/groups/:code/join — public with the link's code (#99, D160,
 * D161). { firstName, phone, code? } joins the group as a member; `code` is
 * the SMS code while the switch is on. The same number joining again (a new
 * phone, a cleared browser) is the same member with a new token, and the old
 * token stops working: with the switch off, whoever types a member's number
 * takes their place, which is why the code is on by default. Someone who left
 * joins again as someone new. A plan with no organiser left makes the next
 * joiner one. 20 an hour per address
 * (60 for a trip open to join); as many people in a plan as System → Groups and
 * split payment allows (200 by default, #748). The
 * guest of honour's number can't join a surprise plan that names it (403,
 * worded as a wrong code), and on a surprise plan an unchecked number never
 * takes over a member, even with the code off (D180).
 *
 * A trip a tour organiser opened (#892, D416, D417): joining takes places,
 * under the plan's lock, so the last one is never given twice: `with`, the
 * first names of the people coming with them, and `sharePhone`, whether the
 * organiser may have their number (false unless sent as true). 409 with why
 * when it is full, closed, booked or paused, before a code is used up.
 * `back: true` is someone already in, on another phone: it takes no place.
 * Nobody who joins one becomes its organiser.
 * On a plan people ask to join (#1130, D428) only someone already in gets in
 * here (`back: true`); anyone else asks (ask.post.ts). A number an organiser
 * said no to, or took out (#1065), is refused on any plan (403).
 * Answers { token, memberId }.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`group-join-try:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  if (!GROUP_CODE.test(code)) throw notFound()
  const g = await loadGroup(code)
  if (!(g.openedAt ? allowRequest(`group-join-open:${clientIp(event)}`, OPEN_JOINS_AN_ADDRESS, 3_600_000) : allowRequest(`group-join:${clientIp(event)}`, 20, 3_600_000))) {
    throw createError({ statusCode: 429, statusMessage: 'Too many tries from here. Try again in an hour.' })
  }
  const body = await readBody(event).catch(() => null)
  // The guest of honour's number can't join a surprise plan that names it (D180): told what a wrong code is told, before any code is used up
  const asked = groupPhone((body as { phone?: unknown } | null)?.phone)
  if (asked && isGuestOfHonour(g, phoneKey(asked))) throw createError({ statusCode: 403, statusMessage: WRONG_CODE })
  // A trip open to join: is there room, asked before their code is used up, and answered the same whether or not the number is in it.
  // `back`: someone already in, on another phone; only their code says whether they are
  const back = (body as { back?: unknown } | null)?.back === true
  const rules = g.openedAt ? await rulesNow(ORGANISER_RULES) : null
  const placesEach = rules?.placesEach ?? 0
  const party = rules ? partyOf(body, rules) : null
  const live = party && !back ? (await mayJoin(g, party.names.length + 1)).live : false
  // Someone new asks first (#1130): said before their code is used up. Under the lock below it is asked again
  if (asksFirst(g) && !back) throw createError({ statusCode: 409, statusMessage: 'Ask to join this plan: its organisers let each person in. Reload the page.' })
  const who = await checkJoiner(body)
  const token = newMemberToken()
  const db = getAdminDB()
  // Read before the plan's row is locked: the setting applies from now, and people already in stay (#748)
  const { membersMax } = await rulesNow(GROUP_RULES)
  const memberId = await db.transaction(async (tx) => {
    const [locked] = await tx.select({ id: groupPlan.id, surprise: groupPlan.surprise, surprisePhoneKey: groupPlan.surprisePhoneKey, openedAt: groupPlan.openedAt, joinBy: groupPlan.joinBy }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
    // Again under the lock: an organiser may have given the number since the plan was read
    if (locked && isGuestOfHonour(locked, phoneKey(who.phone))) throw createError({ statusCode: 403, statusMessage: WRONG_CODE })
    // Leaving clears the number, so a match is always someone still in the plan
    const [had] = await tx.select({ id: groupMember.id }).from(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.phone, who.phone), isNull(groupMember.leftAt))).limit(1)
    if (had) {
      // While the code is on, a number that can't be checked (outside Ghana) can't take over the member it already is
      // and with the code off, nobody takes over a member of a surprise plan: the guest of honour knows their friends' numbers (D180); nor of a trip strangers can join (#892) or ask to (#1130)
      if ((joinCodeOn() || locked?.surprise || locked?.openedAt || locked?.joinBy === 'ask') && !who.checked) throw createError({ statusCode: 409, statusMessage: locked?.joinBy === 'ask' ? NOT_FROM_HERE : 'That number is already in this plan on another phone.' })
      // Someone already in who came through Join: the tick is what they just said, and the people they named come too, once each
      await tx.update(groupMember).set({ firstName: who.firstName, tokenHash: hashToken(token), phoneChecked: who.checked, ...(party && !back ? { sharePhone: party.sharePhone } : {}) }).where(eq(groupMember.id, had.id))
      const trip = party && !back && party.names.length ? await lockedTrip(tx, g.id) : null
      if (trip) {
        const theirs = await tx.select({ firstName: groupTraveller.firstName }).from(groupTraveller).where(and(eq(groupTraveller.groupId, g.id), eq(groupTraveller.addedBy, had.id), isNull(groupTraveller.removedAt)))
        const more = party!.names.filter(n => !theirs.some(t => t.firstName.toLowerCase() === n.toLowerCase()))
        if (theirs.length + more.length > placesEach) throw createError({ statusCode: 409, statusMessage: `One person can take up to ${placesEach} places, and you have ${theirs.length} already.` })
        if (more.length) {
          await checkRoom(tx, trip, live, more.length)
          await changeRosterIn(tx, g.id, async (t) => { await t.insert(groupTraveller).values(more.map(firstName => ({ groupId: g.id, addedBy: had.id, firstName }))) })
          return had.id
        }
      }
      await bump(tx as never, g.id)
      return had.id
    }
    if (locked && asksFirst(locked)) throw createError({ statusCode: 409, statusMessage: back ? (who.checked ? 'That number isn\'t in this plan.' : NOT_FROM_HERE) : 'Ask to join this plan: its organisers let each person in. Reload the page.' })
    // Said no to, or taken out (#1065): told only once their code showed the number is theirs
    if (await keptOut(tx, g.id, who.phone)) throw createError({ statusCode: 403, statusMessage: who.checked ? NOT_FOR_YOU : NOT_FROM_HERE })
    // A surprise takes no one new from its first day (D258): whoever holds the link then (the guest of honour, sent to the album,
    // or someone they forward it to) must not join and see the rest of the day. Members already in can still join on another phone
    if (locked?.surprise && new Date().toISOString().slice(0, 10) >= g.onDate) throw createError({ statusCode: 403, statusMessage: SURPRISE_STARTED })
    if (party && back) throw createError({ statusCode: 409, statusMessage: 'That number isn\'t in this trip.' })
    if (party) {
      // Again under the lock: two people after the last place get one yes
      const trip = await lockedTrip(tx, g.id)
      if (trip) await checkRoom(tx, trip, live, party.names.length + 1)
    }
    // Opened while they typed: a list of names is what joining takes now
    else if (locked?.openedAt) throw createError({ statusCode: 409, statusMessage: 'This trip just opened for people to join. Reload the page and take your place.' })
    const inPlan = await tx.$count(groupMember, and(eq(groupMember.groupId, g.id), isNull(groupMember.leftAt)))
    if (inPlan >= membersMax) throw createError({ statusCode: 409, statusMessage: `This plan is full: it takes ${membersMax} people.` })
    // A plan whose organisers have all left gets one back: the next person to join (D160)
    const organisers = party ? 1 : await tx.$count(groupMember, and(eq(groupMember.groupId, g.id), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt)))
    const [m] = await tx.insert(groupMember).values({ groupId: g.id, firstName: who.firstName, phone: who.phone, phoneChecked: who.checked, role: organisers ? 'member' : 'organiser', tokenHash: hashToken(token), sharePhone: party?.sharePhone ?? false }).returning({ id: groupMember.id })
    if (party) await changeRosterIn(tx, g.id, async t => { await t.insert(groupTraveller).values([{ groupId: g.id, memberId: m!.id, addedBy: m!.id, firstName: who.firstName }, ...party.names.map(firstName => ({ groupId: g.id, addedBy: m!.id, firstName }))]) })
    else await bump(tx as never, g.id)
    await askOver(tx, g.id, who.phone)
    await huntJoined(tx, g.id)
    return m!.id
  })
  setHeader(event, 'cache-control', 'no-store')
  return { token, memberId }
})
