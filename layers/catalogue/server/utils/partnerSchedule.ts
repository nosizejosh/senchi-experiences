import { createHash } from 'node:crypto'
import { and, asc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { organization, partnership, product, scheduleException, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { emailAboutOrg, ownersAndAdmins } from '~~/server/utils/orgEmail'
import { allowRequest } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { BOOKING_RULES, latestBookable } from '../../../booking/shared/utils/bookingRules'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { CLOSE_DATES_MAX, datesBetween, nextRules, SCHEDULE_CHANGES_AN_HOUR, scheduleWords, type PartnerRuleInput } from '../../shared/utils/partnerSchedule'
import { PARTNER_SCHEDULE_RULES } from '../../shared/utils/partnerScheduleRules'
import { slotsFor } from '../../shared/utils/slots'
import { canChange } from './partnerListings'
import { queueSlotSync, syncSlots } from './slotSync'
import { keepHuntTimes } from '../../../trails/server/utils/huntTicketGuard'

/**
 * A partner's own days, start times and closed dates (#745, D325), on the
 * host's product it supplies. A change is live at once and the host is told.
 * Nothing already booked moves: a departure somebody booked is kept and only
 * stops selling (`slotChanges()`), and the booking has its own copy of its
 * day and time.
 */
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
type Partner = { id: string, name: string }
const fail = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

/** The partner's product under an agreement in force; 404 for another partner's and for the kinds only a host changes */
async function theirs(db: Pick<Tx, 'select'>, partnerId: string, productId: string, lock = false) {
  const rows = db.select({ id: product.id, slug: product.slug, name: product.name, kind: product.kind, priceBasis: product.priceBasis, bookingMode: product.bookingMode, hostId: product.organizationId, host: organization.name, hostSlug: organization.slug })
    .from(product).innerJoin(organization, eq(organization.id, product.organizationId)).innerJoin(partnership, eq(partnership.id, product.partnershipId))
    .where(and(eq(product.id, productId), eq(product.supplierOrganizationId, partnerId), ne(product.organizationId, partnerId), eq(partnership.status, 'active'))).limit(1)
  // One change to a product's days at a time
  const [p] = lock ? await rows.for('update', { of: product }) : await rows
  if (!p || !canChange(p)) throw fail(404, 'Not found')
  return p
}

/** The sets of days still to come, oldest first; ones that have ended are history and left alone */
const rulesOf = (db: Pick<Tx, 'select'>, productId: string, today: string) => db.select({ id: scheduleRule.id, daysOfWeek: scheduleRule.daysOfWeek, startTimes: scheduleRule.startTimes, capacityPerSlot: scheduleRule.capacityPerSlot, minNights: scheduleRule.minNights, validFrom: scheduleRule.validFrom, validTo: scheduleRule.validTo })
  .from(scheduleRule).where(and(eq(scheduleRule.productId, productId), or(isNull(scheduleRule.validTo), gte(scheduleRule.validTo, today)))).orderBy(asc(scheduleRule.validFrom), asc(scheduleRule.createdAt), asc(scheduleRule.id))
/** What the partner read, so a host's change meanwhile is never undone by an open page */
const versionOf = (rules: Awaited<ReturnType<typeof rulesOf>>) => createHash('sha256').update(JSON.stringify(rules)).digest('hex').slice(0, 16)

/**
 * Departures people have booked and paid for, soonest first, in numbers only.
 * From the bookings themselves, not the slots: a group's paid quote takes no
 * places, and it is booked all the same.
 */
type Booked = { date: string, time: string, places: number }
async function bookedOf(productId: string, w: { from: string, to?: string, limit?: number }): Promise<Booked[]> {
  return (await getAdminDB().execute(sql`
    select l.on_date::text as date, l.start_time as time, sum(coalesce(l.units, 1))::int as places
    from booking_line l join booking b on b.id = l.booking_id
    where l.product_id = ${productId}::uuid and l.on_date >= ${w.from}::date ${w.to ? sql`and l.on_date <= ${w.to}::date` : sql``}
      and l.status not in ('cancelled', 'declined') and b.status not in ('requested', 'quoted', 'awaiting_payment', 'expired', 'cancelled', 'refunded')
    group by 1, 2 order by 1, 2 ${w.limit ? sql`limit ${w.limit}` : sql``}`)).rows as unknown as Booked[]
}

/** The days of this product somebody is paying for this minute: if they finish, it is booked like the rest */
async function payingOn(productId: string, from: string): Promise<{ date: string, time: string }[]> {
  return (await getAdminDB().execute(sql`
    select distinct s.on_date::text as date, s.start_time as time from hold h join slot s on s.id = h.slot_id
    where s.product_id = ${productId}::uuid and s.on_date >= ${from}::date and h.status = 'active' and h.expires_at > now()`)).rows as unknown as { date: string, time: string }[]
}

/** A departure the days no longer make: whoever booked it keeps it, and nobody new can. One booked with no set time only needs its day */
const offDays = (rules: Awaited<ReturnType<typeof rulesOf>>, b: { date: string, time: string }) => {
  const day = slotsFor(rules, [], b.date, 1)
  return b.time ? !day.some(s => s.startTime === b.time) : !day.length
}

export async function partnerScheduleView(partnerId: string, productId: string) {
  const db = getAdminDB()
  const today = ghanaToday()
  const p = await theirs(db, partnerId, productId)
  const [rules, closed, booked, who] = await Promise.all([
    rulesOf(db, p.id, today),
    db.select({ id: scheduleException.id, date: scheduleException.onDate, by: scheduleException.closedByOrganizationId }).from(scheduleException)
      .where(and(eq(scheduleException.productId, p.id), eq(scheduleException.closed, true), gte(scheduleException.onDate, today))).orderBy(asc(scheduleException.onDate)).limit(400),
    bookedOf(p.id, { from: today, limit: 200 }),
    rulesNow(PARTNER_SCHEDULE_RULES, p.hostId)
  ])
  return {
    product: { id: p.id, name: p.name, host: p.host, priceBasis: p.priceBasis },
    /** False when this host changes days and times itself; closing dates is the partner's either way */
    daysAreMine: who.changedBy === 'partner',
    version: versionOf(rules),
    rules: rules.map(r => ({ id: r.id, days: r.daysOfWeek, times: r.startTimes, places: r.capacityPerSlot, from: r.validFrom > today ? r.validFrom : null, until: r.validTo })),
    closed: closed.map(c => ({ id: c.id, date: c.date, byYou: c.by === partnerId })),
    booked: booked.map(b => ({ ...b, closed: offDays(rules, b) || closed.some(c => c.date === b.date) }))
  }
}

/** Slots remade before the answer, so a date closed is closed; the job does it within the minute if that fails */
async function liveNow(productId: string) {
  // A new time, or a day opened again, has the places its list of cars says (#1118)
  await syncFleetProducts({ productId, reason: 'no car can go' })
  try {
    await syncSlots([productId])
  }
  catch {
    await queueSlotSync(productId)
  }
  await clearPublicCaches()
}

function notTooOften(partnerId: string) {
  if (!allowRequest(`partner-schedule:${partnerId}`, SCHEDULE_CHANGES_AN_HOUR, 3_600_000)) throw fail(429, 'You\'ve changed a lot in the last hour. Try again later, or message your host.')
}

/** The most departures one email lists */
const LISTED = 40

async function tellHost(partner: Partner, p: Awaited<ReturnType<typeof theirs>>, subject: string, lines: string[], booked: Booked[], paying = false) {
  const to = await ownersAndAdmins(p.hostId)
  const kept = booked.slice(0, LISTED).map(b => `- ${b.date}${b.time ? ` at ${b.time}` : ''}: ${b.places} booked`)
  await emailAboutOrg(to.length ? to : attentionRecipients(), `${partner.name}: ${subject}`,
    [...lines, '',
      ...(booked.length ? ['Already booked, and staying as booked. Check with them if you\'re not sure:', ...kept, ...(booked.length > LISTED ? [`- and ${booked.length - LISTED} more`] : [])] : ['Nobody has booked what this changes.']),
      ...(paying ? ['', 'Someone is paying for one of these right now. If they finish, it stays booked too.'] : []),
      '', `{base}/admin/${p.hostSlug}/catalogue/products/${p.id}`], { orgId: p.hostId, action: 'schedule.host_told' })
}

/** The partner's days and start times, whole: sets it leaves out go, ones it keeps keep their places and dates */
export async function savePartnerRules(partner: Partner, productId: string, sent: { version: string, rules: PartnerRuleInput[] }, userId: string) {
  const today = ghanaToday()
  const p0 = await theirs(getAdminDB(), partner.id, productId)
  if ((await rulesNow(PARTNER_SCHEDULE_RULES, p0.hostId)).changedBy !== 'partner') throw fail(403, `${p0.host} sets the days and times. Message them to change yours.`)
  notTooOften(partner.id)
  const out = await getAdminDB().transaction(async (tx) => {
    const p = await theirs(tx, partner.id, productId, true)
    await keepHuntTimes(tx, p.id)
    const now = await rulesOf(tx, p.id, today)
    if (versionOf(now) !== sent.version) throw fail(409, 'Your host changed these days since you opened them. Open this page again.')
    const next = nextRules(now, sent.rules, today)
    if ('error' in next) throw fail(422, next.error)
    const [before, after] = [scheduleWords(now, today), scheduleWords(next.rules, today)]
    if (before === after) throw fail(400, 'Nothing changed.')
    const keep = next.rules.flatMap(r => r.id ? [r.id] : [])
    const gone = now.filter(r => !keep.includes(r.id)).map(r => r.id)
    if (gone.length) await tx.delete(scheduleRule).where(inArray(scheduleRule.id, gone))
    for (const { id, ...r } of next.rules) {
      if (id) await tx.update(scheduleRule).set({ daysOfWeek: r.daysOfWeek, startTimes: r.startTimes }).where(eq(scheduleRule.id, id))
      else await tx.insert(scheduleRule).values({ organizationId: p.hostId, productId: p.id, ...r })
    }
    return { p, before, after }
  })
  await liveNow(productId)
  await trace({ action: 'schedule.partner_days', userId, subject: { type: 'product', id: productId }, facts: { partner: partner.id, before: out.before, after: out.after } })
  const db = getAdminDB()
  const now = await rulesOf(db, productId, today)
  const kept = (await bookedOf(productId, { from: today })).filter(b => offDays(now, b))
  const paying = (await payingOn(productId, today)).some(b => offDays(now, b))
  await tellHost(partner, out.p, `new days or times for ${out.p.name}`, [`${partner.name} changed when ${out.p.name} runs. Guests see it now.`, '', `Before: ${out.before}`, `Now: ${out.after}`], kept, paying)
  return { ...await partnerScheduleView(partner.id, productId), kept: kept.length }
}

/** Closes each date from the first to the last. One the host closed stays the host's; one the host gave other places keeps them for when it opens again */
export async function closePartnerDates(partner: Partner, productId: string, range: { from: string, to: string }, userId: string) {
  const today = ghanaToday()
  const dates = datesBetween(range.from, range.to)
  if (!dates) throw fail(400, 'The last day is before the first')
  if (dates.length > CLOSE_DATES_MAX) throw fail(422, `Close up to ${CLOSE_DATES_MAX} days at a time.`)
  if (range.from < today) throw fail(422, 'Choose today or a later day.')
  const last = latestBookable(await rulesNow(BOOKING_RULES))
  if (range.to > last) throw fail(422, `Nobody can book after ${last} yet. Close it nearer the time.`)
  const p0 = await theirs(getAdminDB(), partner.id, productId)
  notTooOften(partner.id)
  const closed = await getAdminDB().transaction(async (tx) => {
    await theirs(tx, partner.id, productId, true)
    const there = await tx.select({ id: scheduleException.id, date: scheduleException.onDate, closed: scheduleException.closed }).from(scheduleException)
      .where(and(eq(scheduleException.productId, productId), gte(scheduleException.onDate, range.from), lte(scheduleException.onDate, range.to)))
    const open = dates.filter(d => !there.some(x => x.date === d && x.closed))
    const changed = there.filter(x => !x.closed).map(x => x.id)
    if (changed.length) await tx.update(scheduleException).set({ closed: true, closedByOrganizationId: partner.id }).where(inArray(scheduleException.id, changed))
    const fresh = open.filter(d => !there.some(x => x.date === d))
    // The host may set one of these dates in the same moment: then it's the host's
    const made = fresh.length
      ? await tx.insert(scheduleException).values(fresh.map(onDate => ({ organizationId: p0.hostId, productId, onDate, closed: true, closedByOrganizationId: partner.id }))).onConflictDoNothing({ target: [scheduleException.productId, scheduleException.onDate] }).returning({ date: scheduleException.onDate })
      : []
    return open.filter(d => !fresh.includes(d) || made.some(m => m.date === d))
  })
  if (!closed.length) throw fail(409, 'Already closed.')
  await liveNow(productId)
  await trace({ action: 'schedule.partner_closed', userId, subject: { type: 'product', id: productId }, facts: { partner: partner.id, dates: closed, ...(closed.length > 1 ? { from: closed[0], to: closed.at(-1) } : { date: closed[0] }) } })
  const kept = (await bookedOf(productId, range)).filter(b => closed.includes(b.date))
  const paying = (await payingOn(productId, today)).some(b => closed.includes(b.date))
  const words = closed.length === 1 ? closed[0]! : `${closed[0]} to ${closed.at(-1)}`
  await tellHost(partner, p0, `${p0.name} closed ${words}`, [`${partner.name} closed ${p0.name} on ${words}${closed.length > 1 ? ` (${closed.length} days)` : ''}. Nobody new can book it then.`], kept, paying)
  return { ...await partnerScheduleView(partner.id, productId), kept: kept.length }
}

/** Opens a date the partner closed itself; one the host closed is the host's to open (404) */
export async function openPartnerDate(partner: Partner, productId: string, exceptionId: string, userId: string) {
  const p0 = await theirs(getAdminDB(), partner.id, productId)
  notTooOften(partner.id)
  const date = await getAdminDB().transaction(async (tx) => {
    await theirs(tx, partner.id, productId, true)
    const [x] = await tx.select().from(scheduleException).where(and(eq(scheduleException.id, exceptionId), eq(scheduleException.productId, productId), eq(scheduleException.closedByOrganizationId, partner.id))).limit(1)
    if (!x) throw fail(404, 'Your host closed that date, or it\'s open already.')
    if (x.capacity == null) await tx.delete(scheduleException).where(eq(scheduleException.id, x.id))
    else await tx.update(scheduleException).set({ closed: false, closedByOrganizationId: null }).where(eq(scheduleException.id, x.id))
    return x.onDate
  })
  await liveNow(productId)
  await trace({ action: 'schedule.partner_opened', userId, subject: { type: 'product', id: productId }, facts: { partner: partner.id, date } })
  await tellHost(partner, p0, `${p0.name} is open again on ${date}`, [`${partner.name} opened ${p0.name} again on ${date}. Guests can book it.`], await bookedOf(productId, { from: date, to: date }))
  return await partnerScheduleView(partner.id, productId)
}
