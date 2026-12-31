import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { booking, bookingLine, groupAsk, groupComment, groupJoinCode, groupMember, groupPlan, groupQuestion, groupSuggestion, groupTraveller, groupVote, product, theme, weatherChange, type GroupBudget, type GroupPlanBody, type MemberFlight, type MemberFlights } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { gsmText, sendSms, ghanaMobile } from '~~/server/utils/sms'
import { normaliseAddress } from '~~/server/utils/outbox'
import { keepCode } from '~~/server/utils/codeCover'
import { hasStopped } from '~~/server/utils/messageLog'
import { sendWhatsApp, whatsappOn } from '~~/server/utils/whatsapp'
import { CODE_MINUTES, template } from '../../../messaging/shared/utils/templates'
import { driveByRoad, layoutDay, type LayoutStop, type StopKind } from '../../../catalogue/shared/utils/dayLayout'
import { planDay, planRequest, type PlannedDay } from '../../../catalogue/server/utils/planQuote'
import { groupDayLines, linesToLayout, meetPoint, TRIP_STATUSES, tripStops, type TripStop } from '../../../booking/shared/utils/tripCard'
import { groupBooking, splitView } from '../../../booking/server/utils/splitPayment'
import { organiserRewardView } from '../../../organisers/server/utils/organiserReward'
import type { OrganiserRewardView } from '../../../organisers/shared/utils/organiserReward'
import { lastReminded } from '../../../booking/server/utils/splitReminders'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { GROUP_RULES } from '../../shared/utils/groupRules'
import { DAY_RULES, PICKUP_RULES, ROAD_RULES, layoutRulesOf } from '../../../catalogue/shared/utils/plannerRules'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { allowanceOf } from '../../../booking/shared/utils/split'
import { paidCount, trackPayers, type TrackedPayer } from '../../shared/utils/groupMoney'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { linkKeep, retentionEras, retentionOf } from '../../../booking/server/utils/retentionPeriods'
import { GROUP_CODE_ALPHABET, GROUP_MEMBER_HEADER, cleanFirstName, faceLetters, questionOpen, questionPrompt, tally, type GroupOptionShape, type GroupQuestionKind, type PlanWish } from '../../shared/utils/groupPlan'
import { applyRoster, partsByChoices, plannedOf, plannerView, GUESTS_MAX, sizeAfter, type RosterPerson } from '../../shared/utils/groupRoster'
import { endSurpriseInAlbum } from '../../../memories/server/utils/memoryHonour'
import { dropHuntPlayers, forgetHunts, huntOnPlan } from '../../../trails/server/utils/huntPeople'
import { openViewOf, strangerTrip, type OpenTripView } from '../../../organisers/server/utils/openTrips'
import { asksFirst, askViewOf, doorOf, forgetOldAsks, keepOut, type AskRow, type AskView, type DoorView } from './groupAsks'
import { surpriseView, type GroupSurprise, type SurpriseView } from '../../shared/utils/surprise'
import { planTown } from './planTown'

/**
 * Shared trip plans (#99, D160, D161). Everything the group routes share:
 * the join-code switch, codes and tokens, finding the member behind a
 * request, the SMS code, and the view the page shows. Phones are never
 * returned or logged; logs carry the group's code and counts only.
 */

/** D161: the SMS code is asked for unless NUXT_GROUP_JOIN_CODE=false (read per request, so a Railway change needs a restart, not a release) */
export const joinCodeOn = (env: Record<string, string | undefined> = process.env) => String(env.NUXT_GROUP_JOIN_CODE ?? 'true').trim().toLowerCase() !== 'false'

const secret = () => String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')

export function newGroupCode(): string {
  let s = ''
  for (let i = 0; i < 12; i++) s += GROUP_CODE_ALPHABET[randomInt(GROUP_CODE_ALPHABET.length)]
  return s
}
export const newMemberToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
/** HMAC of a phone, as join codes and the guest of honour's number are kept (D161, D180) */
export const phoneKey = (phone: string) => createHmac('sha256', secret()).update(`group-phone:${phone}`).digest('hex')
const codeKey = (phone: string, code: string) => createHmac('sha256', secret()).update(`group-code:${phone}:${code}`).digest('hex')

/** A phone as stored: E.164, Ghana's 0… read as +233; anything else null */
export function groupPhone(raw: unknown): string | null {
  // 00 233 … is how many phones write +233 …
  const n = normaliseAddress(String(raw ?? '').trim().replace(/^00(?=\d)/, '+'))
  return n && !n.includes('@') ? (ghanaMobile(n) ?? (n.startsWith('+233') ? null : n)) : null
}

/** A short tag for a group in logs: the code itself would let anyone who reads the log open the plan */
export const logTag = (code: string) => createHash('sha256').update(`group-log:${code}`).digest('hex').slice(0, 8)

/** The guest of honour's number on a surprise plan that names it (D180) */
export const isGuestOfHonour = (g: { surprisePhoneKey: string | null }, key: string) => !!g.surprisePhoneKey && g.surprisePhoneKey === key
/** What the guest of honour's number is told when it tries to join: the same words as a wrong code, so nothing says why (D180) */
export const WRONG_CODE = 'That code didn\'t work. Check the message, or ask for a new code.'

export const notFound = () => createError({ statusCode: 404, statusMessage: 'This plan isn\'t here any more' })

export type GroupRow = typeof groupPlan.$inferSelect
export type MemberRow = typeof groupMember.$inferSelect

/** The group behind a link's code; 404 once forgotten or past the days it is kept after the trip (System → Guests and data, 60 by default, #664) */
export async function loadGroup(code: string): Promise<GroupRow> {
  const [g] = await getAdminDB().select().from(groupPlan).where(eq(groupPlan.code, code)).limit(1)
  if (!g || g.forgottenAt) throw notFound()
  if (Date.parse(`${g.endsOn}T23:59:59Z`) + (await retentionOf(g.createdAt)).planDays * 86_400_000 < Date.now()) throw notFound()
  return g
}

/** The member whose token came with the request, if any (and still in the group) */
export async function memberOf(event: H3Event, groupId: string): Promise<MemberRow | null> {
  const token = String(getRequestHeader(event, GROUP_MEMBER_HEADER) ?? '')
  if (!/^[\w-]{40,60}$/.test(token)) return null
  const [m] = await getAdminDB().select().from(groupMember)
    .where(and(eq(groupMember.groupId, groupId), eq(groupMember.tokenHash, hashToken(token)), isNull(groupMember.leftAt))).limit(1)
  return m ?? null
}

/** Something changed: open pages refresh on their next look */
export const bump = (db: ReturnType<typeof getAdminDB>, groupId: string) =>
  db.update(groupPlan).set({ version: sql`${groupPlan.version} + 1` }).where(eq(groupPlan.id, groupId))

/** The trip's last day: the date plus its nights */
export function endsOn(plan: GroupPlanBody): string {
  const d = new Date(`${plan.date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + (plan.nights ?? 0))
  return d.toISOString().slice(0, 10)
}

/**
 * Checks a plan the way the quote engine reads it and prices it once, so a
 * group never holds a plan the planner couldn't (unknown occasion, past
 * date, more than 12 stops, a stop twice, an unpublished stop added).
 * Labels are kept as the planner sent them, cut to 80 characters.
 * `day` is the day the group's plan has already: keeping it isn't a new
 * booking, so the first day people can book from doesn't apply (#916, D374).
 */
export async function checkPlan(input: unknown, day?: string): Promise<GroupPlanBody> {
  const p = (input ?? {}) as Partial<GroupPlanBody>
  const stops = Array.isArray(p.stops) ? p.stops.slice(0, 12) : []
  const request = {
    theme: p.theme,
    date: p.date,
    guests: p.guests,
    ...(p.nights ? { nights: p.nights } : {}),
    stops: stops.map(s => (s?.day || s?.guests) ? { product: s.product, ...(s.day ? { day: s.day } : {}), ...(s.guests ? { guests: s.guests } : {}) } : s?.product)
  }
  const parsed = planRequest.safeParse(request)
  if (!parsed.success || !stops.length) throw createError({ statusCode: 400, statusMessage: 'Give the plan\'s occasion, date, group size and 1 to 12 different stops.' })
  await planDay(parsed.data, {}, { exists: parsed.data.date === day })
  return {
    theme: parsed.data.theme,
    ...(typeof p.name === 'string' && p.name.trim() ? { name: p.name.trim().slice(0, 60) } : {}),
    date: parsed.data.date,
    guests: parsed.data.guests,
    ...(parsed.data.nights ? { nights: parsed.data.nights } : {}),
    stops: stops.map(s => ({
      product: s.product,
      label: String(s.label ?? s.product).slice(0, 80),
      ...(typeof s.at === 'string' && /^\d{2}:\d{2}$/.test(s.at) ? { at: s.at } : {}),
      ...(Number.isInteger(s.day) && s.day! > 0 && s.day! <= 30 ? { day: s.day } : {}),
      ...(Number.isInteger(s.guests) && s.guests! > 0 && s.guests! <= 200 ? { guests: s.guests } : {}),
      ...(s.auto === true ? { auto: true } : {})
    }))
  }
}

/* ----- The code (D161) ----- */

const CODE_TRIES = 5

/**
 * Sends a 6-digit code to a Ghana mobile, through the outbox (D88). Only
 * hashes are stored. Returns why not when it can't go (the switch is off,
 * the number isn't a Ghana mobile, SMS isn't set up, the outbox held it).
 */
export async function sendJoinCode(phone: string, occasion: string | null): Promise<{ sent: boolean, why?: string }> {
  if (!ghanaMobile(phone)) return { sent: false, why: 'not_ghana' }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const db = getAdminDB()
  // Asked again while one still works: the first may be on a phone with no data, so this one is a text
  const [again] = await db.select({ id: groupJoinCode.id }).from(groupJoinCode).where(and(eq(groupJoinCode.phoneHash, phoneKey(phone)), isNull(groupJoinCode.usedAt), gt(groupJoinCode.expiresAt, new Date()))).limit(1)
  await db.insert(groupJoinCode).values({ phoneHash: phoneKey(phone), codeHash: codeKey(phone, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) })
  // The words come from the database (the occasion's name), never from the request, so nobody can text their own message
  // A surprise plan's text says only "a plan" (D180)
  const byText = () => sendSms(phone, gsmText(`${code} is your code to plan ${occasion ? `a ${occasion}` : 'a trip'} together. It works for ${CODE_MINUTES} minutes.`), 'Group plan code')
  // WhatsApp first while it is on (#715, D339). It isn't in the message ledger, which keeps words: a code is stored nowhere but as a hash
  if (!again && whatsappOn() && !(await hasStopped(phone))) {
    const w = await sendWhatsApp(phone, template('plan_code', [code], { link: code }), 'Group plan code')
    if (w.status === 'sent') {
      if (w.id) keepCode(w.id, CODE_MINUTES, byText)
      return { sent: true }
    }
    if (w.status === 'held') return { sent: false, why: 'held' }
  }
  // With no clear answer from WhatsApp the same code goes by text: it works once
  const r = await byText()
  if (r.status === 'sent' || r.status === 'unclear') return { sent: true }
  return { sent: false, why: r.status }
}

/** True once, for the newest unexpired code for this phone; five wrong tries end it */
export async function useJoinCode(phone: string, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false
  const db = getAdminDB()
  const [row] = await db.select().from(groupJoinCode)
    .where(and(eq(groupJoinCode.phoneHash, phoneKey(phone)), isNull(groupJoinCode.usedAt), gt(groupJoinCode.expiresAt, new Date()), lt(groupJoinCode.attempts, CODE_TRIES)))
    .orderBy(desc(groupJoinCode.createdAt)).limit(1)
  if (!row) return false
  // Each try is counted before the code is compared, in one statement, so guesses sent at once can't pass the limit
  const [tried] = await db.update(groupJoinCode).set({ attempts: sql`${groupJoinCode.attempts} + 1` })
    .where(and(eq(groupJoinCode.id, row.id), isNull(groupJoinCode.usedAt), lt(groupJoinCode.attempts, CODE_TRIES))).returning({ id: groupJoinCode.id })
  if (!tried) return false
  const want = Buffer.from(row.codeHash, 'hex')
  const got = Buffer.from(codeKey(phone, code), 'hex')
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false
  const used = await db.update(groupJoinCode).set({ usedAt: new Date() }).where(and(eq(groupJoinCode.id, row.id), isNull(groupJoinCode.usedAt))).returning({ id: groupJoinCode.id })
  return used.length === 1
}

/* ----- Who is coming (#100, D176) ----- */

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type TravellerRow = typeof groupTraveller.$inferSelect

/** The stays among these products: shared by the whole group, never skipped (D176) */
export async function staysAmong(db: Db | Tx, slugs: string[]): Promise<Set<string>> {
  if (!slugs.length) return new Set()
  const rows = await db.select({ slug: product.slug }).from(product).where(and(inArray(product.slug, slugs), eq(product.priceBasis, 'night')))
  return new Set(rows.map(r => r.slug))
}

/** The people on the list, in the order they were put on */
export const rosterOf = (db: Db | Tx, groupId: string) =>
  db.select().from(groupTraveller).where(and(eq(groupTraveller.groupId, groupId), isNull(groupTraveller.removedAt))).orderBy(asc(groupTraveller.createdAt), asc(groupTraveller.id))

const rosterError = (statusMessage: string) => createError({ statusCode: 409, statusMessage })

/**
 * A plan with its headcounts from the list (D176), inside the caller's
 * transaction, after it has locked the plan's row. `keepSize` takes the
 * group size as it stands (settling and adding a suggestion never set it;
 * only the planner's save does). Skips of stops no longer in the plan, or of stays, are
 * dropped from each person, then each stop's count follows the choices.
 * 409 when a stop would be left with nobody.
 */
export async function withRoster(tx: Tx, groupId: string, plan: GroupPlanBody, opts: { keepSize?: boolean } = {}): Promise<GroupPlanBody> {
  // Settling or adding a suggestion never sets the size: the size as it stands now, read under the caller's lock, stays
  if (opts.keepSize) {
    const [now] = await tx.select({ plan: groupPlan.plan }).from(groupPlan).where(eq(groupPlan.id, groupId))
    if (now) plan = { ...plan, guests: now.plan.guests }
  }
  const people = await rosterOf(tx, groupId)
  if (!people.length) return plan
  const stays = await staysAmong(tx, plan.stops.map(s => s.product))
  const skippable = new Set(plan.stops.map(s => s.product).filter(p => !stays.has(p)))
  for (const p of people) {
    const kept = p.skips.filter(x => skippable.has(x))
    if (kept.length !== p.skips.length) {
      await tx.update(groupTraveller).set({ skips: kept }).where(eq(groupTraveller.id, p.id))
      p.skips = kept
    }
  }
  if (people.length > plan.guests) throw rosterError(`${people.length} people are on the list, so the group can't be smaller than that. Take someone off the list first.`)
  const r = applyRoster(plan, people, stays)
  if ('error' in r) throw rosterError(r.error)
  return r.plan as GroupPlanBody
}

/**
 * Carries each stop's planner count (`planned`) from the plan as it was to
 * a plan the quote engine has just checked (which drops it), for changes
 * that aren't the planner's: settling and adding a suggestion. A stop that
 * wasn't there before is for the whole group.
 */
export function keepPlanned(prev: GroupPlanBody, next: GroupPlanBody): GroupPlanBody {
  return { ...next, stops: next.stops.map((s) => {
    const was = prev.stops.find(x => x.product === s.product)
    return { ...s, planned: was ? plannedOf(was) : null }
  }) }
}

/**
 * Changes the list under a lock on the plan, so two changes at once never
 * miscount: `change` adds, edits or takes people off inside the transaction;
 * then the group size follows (`sizeAfter()`: joining fills an unnamed
 * place, dropping out takes one away) and each stop's count follows the
 * choices (`applyRoster()`). With `keepPlaceIfStuck` (taking someone off),
 * a smaller group that would leave a stop with nobody keeps their place
 * unnamed instead. The plan's revision doesn't move, so an
 * organiser's open planner isn't put out of date (the planner's save takes
 * the list's counts too). 409 when the change would leave a stop with
 * nobody; then nothing changes.
 */
export async function changeRoster(groupId: string, change: (tx: Tx, people: TravellerRow[]) => Promise<void>, opts: { keepPlaceIfStuck?: boolean } = {}) {
  await getAdminDB().transaction(tx => changeRosterIn(tx, groupId, change, opts))
}
/** The same inside a caller's transaction: joining an open trip takes its places as it joins (#892, D416) */
export async function changeRosterIn(tx: Tx, groupId: string, change: (tx: Tx, people: TravellerRow[]) => Promise<void>, opts: { keepPlaceIfStuck?: boolean } = {}) {
  const [g] = await tx.select({ plan: groupPlan.plan, openNow: groupPlan.openNow }).from(groupPlan).where(eq(groupPlan.id, groupId)).for('update')
  if (!g) throw notFound()
  const before = await rosterOf(tx, groupId)
  await change(tx, before)
  const after = await rosterOf(tx, groupId)
  // While a trip is open to join its size is its places (#892, D416): one given up is there for someone else
  const guests = g.openNow ? Math.max(g.plan.guests, after.length) : sizeAfter(g.plan.guests, before.length, after.length)
  // System → Groups and split payment's limit stops adding (#662, D276); a list already longer keeps its names and can still be edited
  if (after.length > before.length) {
    const { rosterMax } = await rulesNow(GROUP_RULES)
    if (after.length > rosterMax) throw rosterError(`The list is full: a plan can name ${rosterMax} people.`)
  }
  if (after.length > guests) throw rosterError(`The list is full: a plan can name ${GUESTS_MAX} people.`)
  const stays = await staysAmong(tx, g.plan.stops.map(s => s.product))
  let next = applyRoster({ ...g.plan, guests }, after, stays)
  // Taking someone off who was the last on a stop: their place stays in the group, unnamed, as when a member leaves
  if ('error' in next && opts.keepPlaceIfStuck && guests < g.plan.guests) next = applyRoster(g.plan, after, stays)
  if ('error' in next) throw rosterError(next.error)
  if (JSON.stringify(next.plan) !== JSON.stringify(g.plan)) await tx.update(groupPlan).set({ plan: next.plan as GroupPlanBody }).where(eq(groupPlan.id, groupId))
  await bump(tx as unknown as Db, groupId)
}

/** Who may change a person's choices, note or place on the list: themselves, whoever put them on, or an organiser */
export const mayEdit = (t: Pick<TravellerRow, 'memberId' | 'addedBy'>, me: Pick<MemberRow, 'id' | 'role'>) =>
  me.role === 'organiser' || t.memberId === me.id || t.addedBy === me.id

/* ----- What the page shows ----- */

export interface GroupViewStop extends TripStop {
  amountPesewas: number | null
  unitPricePesewas: number | null
  units: number | null
  unitLabel: string | null
  availability: string | null
  /** Departures with room for the group, and those without (#734) */
  startTimes: string[]
  fullTimes: string[]
}
export interface GroupViewQuestion {
  id: string
  stop: string
  kind: GroupQuestionKind
  prompt: string
  options: Array<GroupOptionShape & { voters: string[] }>
  either: string[]
  leading: string | null
  closesAt: string | null
  open: boolean
  settledOption: string | null
  mine: string | null
}
/** A member's flight as the page and the planner read it: `day` of the trip, or null when the trip's dates no longer take it in */
export type MemberFlightView = MemberFlight & { day: number | null, out?: true }
export interface MemberFlightsView { in: MemberFlightView | null, out: MemberFlightView | null }

/** Days from the trip's first to a date */
const tripDay = (first: string, date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000)
/** A flight in lands on one of the trip's days; a flight home may leave the morning after */
export function flightDay(plan: Pick<GroupPlanBody, 'date' | 'nights'>, way: 'in' | 'out', date: string): number | null {
  const day = tripDay(plan.date, date)
  return day >= 0 && day <= (plan.nights ?? 0) + (way === 'out' ? 1 : 0) ? day : null
}
const flightsView = (plan: GroupPlanBody, f: MemberFlights | null): MemberFlightsView => ({
  in: f?.in ? { ...f.in, day: flightDay(plan, 'in', f.in.date) } : null,
  out: f?.out ? { ...f.out, day: flightDay(plan, 'out', f.out.date), out: true } : null
})

export interface GroupView {
  code: string
  version: number
  /** What the planner sends back with `plan` (D160) */
  planRev: number
  theme: string
  occasion: string
  tokens: unknown
  name: string | null
  date: string
  nights: number | null
  guests: number
  /** The trip is booked: the stops, date and nights are the booking's, and the plan can't be changed here (#753) */
  booked: boolean
  plan: GroupPlanBody
  stops: GroupViewStop[]
  /** The town the trip is in, in words, for its link (#1198); null when no stop's place is known, and on a locked plan */
  town: string | null
  total: { totalPesewas: number | null, pricedTotalPesewas: number, perPersonPesewas: number | null, toConfirm: number } | null
  members: Array<{ id: string, firstName: string, face: string, organiser: boolean }>
  questions: GroupViewQuestion[]
  comments: Array<{ id: string, target: string, stop: string | null, memberId: string | null, firstName: string, body: string, at: string }>
  suggestions: Array<{ id: string, product: string, label: string, memberId: string | null, firstName: string }>
  me: { id: string, firstName: string, organiser: boolean } | null
  joinCode: boolean
  /** Who is coming (#100, D176): first names, the stops each skips, their part of the price; a note only for those who may change the person */
  roster: Array<{ id: string, firstName: string, face: string, memberId: string | null, skips: string[], note: string | null, partPesewas: number | null, overPesewas: number | null, canEdit: boolean }>
  /** The team's budget (#103, D219), for members; null when none. `linked`: the host linked the trip to the company's record, whose name it shows (#614, D253) */
  budget: (GroupBudget & { allowancePesewas: number, linked: boolean }) | null
  /** Places in the group nobody has named yet, and what they come to */
  unnamed: { places: number, pesewas: number | null }
  /** The plan as the planner opens it: each stop with the planner's own count, not the list's (D176) */
  plannerPlan: GroupPlanBody
  /** What the group would like from its host (#868, D377): members only, never who wrote it */
  wishes: PlanWish[]
  /** The stops a person can skip: everything but stays */
  skippable: string[]
  /** I'm on the list (my own entry's id) */
  myPlace: string | null
  /** The group's booking and who has paid their share (#101, D177): members only; the booking page's link for organisers */
  booking: (Omit<NonNullable<Awaited<ReturnType<typeof splitView>>>, 'payers' | 'paidPesewas' | 'refundedPesewas' | 'payerIds' | 'changes'> & {
    /** Weather changes the group is paying in parts, or that went ahead (#642, D288) */
    changes: Array<{ id: string, words: string, applied: boolean, holdUntil: string | null, minePesewas: number, parts: Array<{ number: number, firstName: string, paid: boolean, me: boolean, payPesewas: number | null }> }>
    stamp: string
    link: string | null
    /** Who has paid (#102, D217): amounts null where this member may not see them */
    payers: TrackedPayer[]
    /** null when amounts are hidden from this member */
    paidPesewas: number | null
    refundedPesewas: number | null
    paidCount: { paid: number, of: number }
    /** The organisers showed everyone's amounts to the whole group */
    showAmounts: boolean
    /** When reminders go, as System → Reminders has them now (#660, D274): the last one's hours before the deadline, and how often an organiser may remind one payer */
    reminders: { lastHours: number, nudgeHours: number, /** Days before the rest is due (#1000) */ balanceDays: [number, number] }
  }) | null
  /**
   * Surprise mode (#134, D180). Members see the settings; organisers also
   * get the guest of honour's link code. Null when not a surprise.
   */
  surprise: (GroupSurprise & { link: string | null, hasPhone: boolean }) | null
  /** Minutes a surprise's stop opens before it starts, revealed one at a time (System → Groups and split payment, #662, D276) */
  surpriseOpensBefore: number
  /**
   * Flights on the plan (#644, D298), for members: which ways the site has a
   * car for, my own, how many gave one, and, for organisers only, everyone's.
   * Another member never sees whose flight or when.
   */
  flights: {
    ways: { in: boolean, out: boolean }
    /** Members can still give or change one: until a booking that stands has the cars */
    open: boolean
    /** Big bags one flight can have: System → Planner's */
    maxBags: number
    mine: MemberFlightsView
    added: number
    all: Array<{ memberId: string, firstName: string } & MemberFlightsView> | null
  } | null
  /** The group's hunt (#934), for members: its page is /hunt/<code> */
  hunt: Awaited<ReturnType<typeof huntOnPlan>>
  /** A tour organiser's trip, open to join by link or once so (#892, D416). To someone who hasn't joined, the rest of this answer holds the day and nothing about anyone going */
  open: OpenTripView | null
  /** Ask to join (#1130, D428), to someone outside: the day (nothing at all on a surprise), who to ask, and what this phone asked. Null for a member, and on a plan anyone with the link joins */
  ask: AskView | null
  /** Who can join (#1130): anyone with the link, or only people an organiser lets in. A tour organiser's trip has places instead (`open`) */
  joinBy: 'link' | 'ask'
  /** The organiser's reward (#1100, D493), for people in the plan: what it takes and how far it is; null when this trip has none */
  reward: OrganiserRewardView | null
  /** For organisers: who is asking to join, and who may not. Null for everyone else */
  door: DoorView | null
  /** A surprise plan asked for without a member's token: nothing of the plan is in this answer */
  locked: boolean
}

/** Changes when the group's booking or its money does, so an open page knows to look again */
export const moneyStamp = (v: Awaited<ReturnType<typeof splitView>>) =>
  // Hashed: members compare it, and it carries amounts they may not see (#102, D217)
  v ? createHash('sha256').update(`${v.code}:${v.status}:${v.split ?? ''}:${v.paidPesewas}:${v.refundedPesewas}:${v.payers.map(p => `${p.sharePesewas}${p.status}${p.paidPesewas}`).join(',')}:${v.changes.map(c => `${c.id}${c.parts.map(p => p.paid ? 1 : 0).join('')}`).join(',')}`).digest('base64url').slice(0, 16) : ''

/** The group's booking as a member sees it, or null for a reader or a group that hasn't booked */
/** The company record the host linked the group's booking to (#614, D253): its name, or null. The latest booking that hasn't ended (a completed trip hasn't, D223) */
export async function linkedCompany(groupId: string): Promise<string | null> {
  const r = await getAdminDB().execute(sql`
    select c.name from booking b join corporate_account c on c.id = b.corporate_account_id
    where b.group_plan_id = ${groupId}::uuid and b.status not in ('cancelled', 'refunded', 'expired')
    order by b.created_at desc limit 1`)
  return (r.rows[0] as { name?: string } | undefined)?.name ?? null
}

/** A plan's booking that stands: not ended, and not a hold that ran out. `b`: the booking's alias in the caller's query */
export const heldOrBooked = (b: SQL) => sql`${b}.status not in ('cancelled', 'refunded', 'expired') and not (${b}.status = 'awaiting_payment' and ${b}.hold_expires_at < now())`

/** The group has a booking that still stands, a held one included */
export async function linkedBooking(tx: Pick<Db, 'execute'>, groupId: string): Promise<boolean> {
  const r = await tx.execute(sql`select 1 from booking b where b.group_plan_id = ${groupId}::uuid and ${heldOrBooked(sql`b`)} limit 1`)
  return r.rows.length > 0
}

export async function bookingFor(g: GroupRow, me: MemberRow | null): Promise<GroupView['booking']> {
  if (!me) return null
  const v = await splitView(g.id, me.id)
  if (!v) return null
  const organiser = me.role === 'organiser'
  const [row] = organiser ? await getAdminDB().select({ id: booking.id, onDate: booking.onDate }).from(booking).where(eq(booking.code, v.code)).limit(1) : []
  // Who has paid is everyone's; amounts are the organisers' and each payer's own, unless shown to all (#102, D217)
  const shown = organiser || g.showAmounts
  const told = row && v.split ? await lastReminded(row.id) : null
  const byNumber = told ? new Map(v.payerIds.flatMap(p => told.at.has(p.id) ? [[p.number, told.at.get(p.id)!] as [number, Date]] : [])) : null
  const unreachable = told ? new Set(v.payerIds.filter(p => told.unreachable.has(p.id)).map(p => p.number)) : null
  const payers = trackPayers(v.payers, { shown, deposit: v.phase === 'deposit', reminded: byNumber, unreachable })
  const { payerIds: _ids, ...rest } = v
  const r = await rulesNow(REMINDER_RULES)
  // What came back is an amount too (D217): with two payers it would give away the other's payment
  // Parts of a weather change (#642, D288): who has paid is everyone's; the amounts follow the same rule
  const mine = v.payers.find(p => p.me)?.number
  const changes = v.changes.map(c => ({ ...c, minePesewas: c.parts.find(p => p.number === mine && !p.paid)?.payPesewas ?? 0, parts: c.parts.map(p => ({ number: p.number, firstName: v.payers.find(x => x.number === p.number)?.firstName ?? 'Guest', paid: p.paid, me: p.number === mine, payPesewas: shown || p.number === mine ? p.payPesewas : null })) }))
  return { ...rest, payers, changes, paidPesewas: shown ? v.paidPesewas : null, refundedPesewas: shown ? v.refundedPesewas : null, paidCount: paidCount(payers, v.phase === 'deposit'), showAmounts: g.showAmounts, reminders: { lastHours: r.splitLastHours, nudgeHours: r.splitNudgeGapHours, balanceDays: [r.splitBalanceFirstDays, r.splitBalanceLastDays] }, stamp: moneyStamp(v), link: row ? `/booking/${v.code}?token=${encodeURIComponent(bookingToken(row.id, row.onDate, await linkKeep()))}` : null }
}

/** A booked group's day: its booking's lines, and what a weather change did to them (#753) */
export interface BookedDay {
  id: string
  onDate: string
  nights: number | null
  rules: unknown
  lines: Array<{ productId: string | null, slug: string, label: string, day: number, startTime: string | null, arrival: { at: string, out?: boolean, nextDay?: boolean } | null, amountPesewas: number | null, unitPricePesewas: number | null, units: number | null, unitLabel: string | null }>
  /** A stop swapped for the weather: the one it was, and the one it is now */
  swaps: Array<{ from: string, to: string }>
  /** What a weather change repriced, or added a night to: the plan's own price for these isn't the trip's any more */
  repriced: string[]
}

/** The group's booking as it stands, once it is booked as the trip page counts it; null while it is planned, held or ended */
export async function bookedDay(groupId: string): Promise<BookedDay | null> {
  const db = getAdminDB()
  const [b] = await db.select({ id: booking.id, onDate: booking.onDate, nights: booking.nights, rules: booking.rules }).from(booking)
    .where(and(eq(booking.groupPlanId, groupId), inArray(booking.status, [...TRIP_STATUSES] as Array<typeof booking.$inferSelect.status>))).orderBy(desc(booking.createdAt)).limit(1)
  if (!b) return null
  const [lines, changes] = await Promise.all([
    db.select({ productId: bookingLine.productId, slug: bookingLine.productSlug, label: bookingLine.label, day: bookingLine.day, startTime: bookingLine.startTime, arrival: bookingLine.arrival, amountPesewas: bookingLine.amountPesewas, unitPricePesewas: bookingLine.unitPricePesewas, units: bookingLine.units, unitLabel: bookingLine.unitLabel }).from(bookingLine)
      // What a guest ordered in their flat isn't a stop of the trip (#66)
      .where(and(eq(bookingLine.bookingId, b.id), notInArray(bookingLine.status, ['cancelled', 'declined']), isNull(bookingLine.stayOrderId))).orderBy(asc(bookingLine.sortOrder), asc(bookingLine.day)),
    db.select({ kind: weatherChange.kind, to: weatherChange.swapProductSlug, difference: weatherChange.differencePesewas, from: bookingLine.productSlug, stays: sql<string[] | null>`(select array_agg(s.product_slug) from booking_line s where s.id = ${weatherChange.stayLineId} or s.id::text in (select n->>'lineId' from jsonb_array_elements(coalesce(${weatherChange.priced}->'nights', '[]'::jsonb)) n))`, also: sql<string[] | null>`(select array_agg(a->>'product') from jsonb_array_elements(coalesce(${weatherChange.priced}->'also', '[]'::jsonb)) a)` }).from(weatherChange).innerJoin(bookingLine, eq(bookingLine.id, weatherChange.lineId))
      .where(and(eq(weatherChange.bookingId, b.id), eq(weatherChange.status, 'applied'))).orderBy(asc(weatherChange.appliedAt))
  ])
  return { ...b, lines, swaps: changes.flatMap(c => c.kind === 'swap' && c.to ? [{ from: c.from, to: c.to }] : []), repriced: [...new Set(changes.flatMap(c => [...(c.kind === 'swap' ? (c.to ? [c.to] : []) : c.difference !== 0 ? [c.from, ...(c.also ?? [])] : []), ...(c.stays ?? [])]))] }
}

/** A booked day as the trip page lays it out (`/api/trips/:token`): the lines as they are now, so a stop the weather moved or swapped shows where it went */
async function bookedStops(b: BookedDay): Promise<TripStop[]> {
  const ids = b.lines.map(l => l.productId).filter((x): x is string => !!x)
  const products = ids.length ? await getAdminDB().select({ id: product.id, kind: product.kind, durationMinutes: product.durationMinutes, meetingPoint: product.meetingPoint, lat: product.lat, lng: product.lng, waitMinutes: product.pickupWaitMinutes, airportDropoff: product.airportDropoff }).from(product).where(and(inArray(product.id, ids), eq(product.status, 'published'))) : []
  const byId = new Map(products.map(p => [p.id, p]))
  const layout = linesToLayout(groupDayLines(b.lines.map((l) => {
    const p = byId.get(l.productId ?? '')
    return { slug: l.slug, label: l.label, day: l.day, startTime: l.startTime, kind: (p?.kind ?? null) as StopKind | null, durationMinutes: p?.durationMinutes ?? null, place: p?.lat != null && p?.lng != null ? { lat: p.lat, lng: p.lng } : null, waitMinutes: p?.waitMinutes ?? null, out: p?.airportDropoff ?? false, arrival: l.arrival ? { at: l.arrival.at, out: l.arrival.out, nextDay: l.arrival.nextDay } : null }
  })))
  return tripStops(layoutDay(layout, { nights: b.nights ?? undefined, ...layoutRulesOf(b.rules) }), b.onDate, Object.fromEntries(b.lines.map(l => [l.slug, byId.get(l.productId ?? '')?.meetingPoint ?? null])))
}

/**
 * The plan's stops laid out on the day, each with its date, time and meeting
 * point: as the planner would until the group is booked, then from the
 * booking's lines as the trip page does (#753), so a stop a weather change
 * moved or swapped is never listed where it was.
 */
export async function planStops(plan: GroupPlanBody, groupId?: string, day?: BookedDay | null): Promise<TripStop[]> {
  const booked = day === undefined ? (groupId ? await bookedDay(groupId) : null) : day
  if (booked) return bookedStops(booked)
  const db = getAdminDB()
  const slugs = plan.stops.map(s => s.product)
  const products = slugs.length ? await db.select({ slug: product.slug, kind: product.kind, durationMinutes: product.durationMinutes, meetingPoint: product.meetingPoint, lat: product.lat, lng: product.lng, airportDropoff: product.airportDropoff }).from(product).where(and(inArray(product.slug, slugs), eq(product.status, 'published'))) : []
  const bySlug = new Map(products.map(p => [p.slug, p]))
  // Held while its shares come in: the day as its booking was made (#661, D275); not booked yet: System → Planner's rules now
  const held = groupId ? (await getAdminDB().execute(sql`select id, rules from booking where group_plan_id = ${groupId}::uuid and status not in ('cancelled', 'refunded', 'expired') order by created_at desc limit 1`)).rows[0] as { id: string, rules: unknown } | undefined : undefined
  // The drive to the airport (#644) ends the trip: once held, when its first car leaves; until then after the last day's stops, with no flight said
  const cars = held && products.some(p => p.airportDropoff)
    ? (await db.select({ slug: bookingLine.productSlug, day: bookingLine.day, startTime: bookingLine.startTime, arrival: bookingLine.arrival }).from(bookingLine).where(and(eq(bookingLine.bookingId, held.id), notInArray(bookingLine.status, ['cancelled', 'declined'])))).filter(l => l.arrival?.out && l.startTime)
        .sort((x, y) => x.day - y.day || x.startTime.localeCompare(y.startTime))
    : []
  const layout: LayoutStop[] = plan.stops.map((s) => {
    const p = bySlug.get(s.product)
    const car = cars.find(c => c.slug === s.product)
    return {
      product: s.product,
      label: s.label,
      kind: (p?.kind ?? null) as StopKind | null,
      durationMinutes: p?.durationMinutes ?? null,
      place: p?.lat != null && p?.lng != null ? { lat: p.lat, lng: p.lng } : null,
      ...(s.at ? { at: s.at } : {}),
      ...(s.day ? { day: s.day } : {}),
      ...(p?.airportDropoff ? { out: true, arrivals: [car ? { at: car.arrival!.at, day: car.day, carAt: car.startTime.slice(0, 5), nextDay: !!car.arrival!.nextDay } : { at: '', day: s.day ?? plan.nights ?? 0 }] } : {})
    }
  })
  const opts = held
    ? layoutRulesOf(held.rules)
    : await Promise.all([rulesNow(DAY_RULES), rulesNow(ROAD_RULES), rulesNow(PICKUP_RULES)]).then(([rules, road, pickup]) => ({ rules: driveByRoad(rules, layout, road), road, airportWait: pickup.waitMinutes }))
  return tripStops(layoutDay(layout, { nights: plan.nights, ...opts }), plan.date, Object.fromEntries(plan.stops.map(s => [s.product, bySlug.get(s.product)?.meetingPoint ?? null])))
}

/** Everything the group page needs, for whoever is asking (`me` null for a reader; `asked`, what a reader's phone asked of it) */
export async function groupView(g: GroupRow, me: MemberRow | null, asked: AskRow | null = null): Promise<GroupView> {
  const ask = !me && asksFirst(g) ? await askViewOf(g, asked) : null
  // A surprise plan shows nothing of itself to someone who hasn't joined: the guest of honour may have the link (D180)
  if (g.surprise && !me) return { ...lockedView(g), ask }
  // A trip ever opened to join is read by strangers: they get its day, never who is going, what they say or where to meet (D416)
  if (g.openedAt && !me) return { ...lockedView(g), ...await strangerTrip(g), open: await openViewOf(g, null), locked: false }
  // Nor does someone who has to ask: the link may be in a status or a wide group (D428)
  if (ask) return { ...lockedView(g), ...await strangerTrip(g), ask, locked: false }
  const db = getAdminDB()
  const plan = g.plan
  const [[t], members, questions, comments, suggestions, roster, stays] = await Promise.all([
    db.select({ name: theme.name, tokens: theme.tokens }).from(theme).where(eq(theme.slug, g.themeSlug)).limit(1),
    db.select({ id: groupMember.id, firstName: groupMember.firstName, role: groupMember.role, flights: groupMember.flights }).from(groupMember).where(and(eq(groupMember.groupId, g.id), isNull(groupMember.leftAt))).orderBy(asc(groupMember.createdAt)),
    db.select().from(groupQuestion).where(eq(groupQuestion.groupId, g.id)).orderBy(asc(groupQuestion.createdAt)),
    db.select({ id: groupComment.id, target: groupComment.target, memberId: groupComment.memberId, body: groupComment.body, at: groupComment.createdAt }).from(groupComment).where(and(eq(groupComment.groupId, g.id), isNull(groupComment.deletedAt))).orderBy(desc(groupComment.createdAt)).limit(300),
    db.select({ id: groupSuggestion.id, product: groupSuggestion.product, label: groupSuggestion.label, memberId: groupSuggestion.memberId }).from(groupSuggestion).where(and(eq(groupSuggestion.groupId, g.id), eq(groupSuggestion.status, 'open'))).orderBy(asc(groupSuggestion.createdAt)),
    rosterOf(db, g.id),
    staysAmong(db, plan.stops.map(s => s.product))
  ])
  const names = new Map(members.map(m => [m.id, m.firstName]))
  // Only people still in the plan count (D160: someone who leaves is forgotten at once)
  const votes = (questions.length ? await db.select({ questionId: groupVote.questionId, memberId: groupVote.memberId, option: groupVote.option }).from(groupVote).where(inArray(groupVote.questionId, questions.map(q => q.id))) : []).filter(v => names.has(v.memberId))
  const allNames = members.map(m => m.firstName)

  // Prices and times, as the planner would show them; a plan that can't be priced now still shows its stops
  let quoteLines = new Map<string, { amountPesewas: number | null, unitPricePesewas: number | null, units: number | null, unitLabel: string, availability: string, startTimes: string[], fullTimes: string[] }>()
  let total: GroupView['total'] = null
  let day: PlannedDay | null = null
  try {
    const parsed = planRequest.parse({ theme: plan.theme, date: plan.date, guests: plan.guests, ...(plan.nights ? { nights: plan.nights } : {}), stops: plan.stops.map(s => (s.day || s.guests) ? { product: s.product, ...(s.day ? { day: s.day } : {}), ...(s.guests ? { guests: s.guests } : {}) } : s.product) })
    // The plan's own booking doesn't make its own nights full (#274)
    day = await planDay(parsed, { groupPlanId: g.id })
    const { quote } = day
    quoteLines = new Map(quote.lines.map(l => [l.product, { amountPesewas: l.amountPesewas, unitPricePesewas: l.unitPricePesewas, units: l.units, unitLabel: l.unitLabel, availability: l.availability, startTimes: l.availability === 'full' ? [] : l.startTimes, fullTimes: l.fullTimes ?? [] }]))
    total = { totalPesewas: quote.totalPesewas ?? null, pricedTotalPesewas: quote.pricedTotalPesewas, perPersonPesewas: quote.perPersonPesewas ?? null, toConfirm: quote.lines.filter(l => l.amountPesewas == null).length }
  }
  catch { /* a past date or a stop no longer offered: shown without prices */ }

  // Booked: the list is the booking's own lines (#753)
  const booked = await bookedDay(g.id)
  const laid = await planStops(plan, g.id, booked)
  // What a weather change swapped in, moved to another price or added a night to costs what its lines say; the rest what the plan's quote did
  const repriced = new Map((booked?.repriced ?? []).flatMap((slug) => {
    const ls = booked!.lines.filter(l => l.slug === slug)
    return ls.length ? [[slug, { amountPesewas: ls.some(l => l.amountPesewas == null) ? null : ls.reduce((n, l) => n + l.amountPesewas!, 0), unitPricePesewas: ls.length === 1 ? ls[0]!.unitPricePesewas : null, units: ls.length === 1 ? ls[0]!.units : null, unitLabel: ls[0]!.unitLabel ?? '', availability: 'open', startTimes: [] as string[] }] as const] : []
  }))
  // The plan's price isn't the trip's once a weather change or a new date moved it: what was paid is under the group's booking
  if (booked && (booked.repriced.length || booked.onDate !== plan.date)) total = null
  // The organiser's place came off once enough had paid (#1100, D493): the page's total is the booking's
  const latest = me ? await groupBooking(db, g.id) : null
  const held = latest && !['cancelled', 'refunded', 'expired'].includes(latest.status) ? latest : null
  if (total?.totalPesewas != null && held?.organiserRewardPesewas) total = { ...total, totalPesewas: Math.max(0, total.totalPesewas - held.organiserRewardPesewas) }
  const stops: GroupViewStop[] = laid.map(s => {
    const l = repriced.get(s.product) ?? quoteLines.get(s.product)
    return { ...s, amountPesewas: l?.amountPesewas ?? null, unitPricePesewas: l?.unitPricePesewas ?? null, units: l?.units ?? null, unitLabel: l?.unitLabel ?? null, availability: l?.availability ?? null, startTimes: l?.startTimes ?? [], fullTimes: l?.fullTimes ?? [] }
  })

  // A question's comments stay with its stop; after a swap, with the stop that took its place
  const questionStop = new Map(questions.map((q) => {
    const swapped = q.kind === 'swap' && q.settledOption ? q.options.find(o => o.id === q.settledOption)?.product : null
    return [q.id, swapped ?? q.stop]
  }))
  // …and after a weather swap, with the stop that took its place (#753)
  const nowAt = (slug: string | null) => booked && slug ? booked.swaps.reduce((at, x) => at === x.from ? x.to : at, slug) : slug
  const commentStop = (target: string) => nowAt(target.startsWith('stop:') ? target.slice(5) : (questionStop.get(target.slice(9)) ?? null))

  // Each person's part, from the same quote lines the page shows (D176); unpriced stops are left out
  const people: RosterPerson[] = roster.map(r => ({ id: r.id, skips: r.skips }))
  const priced = plan.stops.map(s => ({ product: s.product, amountPesewas: quoteLines.get(s.product)?.amountPesewas ?? null }))
  // Only for a day priced in full: a part of a day still to confirm would look like the whole price
  const parts = total?.totalPesewas != null ? partsByChoices(priced, people, plan.guests, stays, plan.stops) : null
  const rosterNames = roster.map(r => r.firstName)

  const now = Date.now()
  // Cars to and from the airport that can be booked now (#644)
  const cars = me ? await db.selectDistinct({ pickup: product.airportPickup, dropoff: product.airportDropoff }).from(product).where(and(eq(product.status, 'published'), or(product.airportPickup, product.airportDropoff))) : []
  const flights = me
    ? {
        ways: { in: cars.some(c => c.pickup), out: cars.some(c => c.dropoff) },
        open: !(await linkedBooking(db, g.id)),
        maxBags: (await rulesNow(PICKUP_RULES)).maxBags,
        mine: flightsView(plan, me.flights),
        added: members.filter(m => m.flights?.in || m.flights?.out).length,
        all: me.role === 'organiser' ? members.filter(m => m.flights?.in || m.flights?.out).map(m => ({ memberId: m.id, firstName: m.firstName, ...flightsView(plan, m.flights) })) : null
      }
    : null
  // A team budget (#103, D219): members see the company and the allowance; the record's name once the host links the trip (#614, D253)
  const linkedTo = g.budget && me ? await linkedCompany(g.id) : null
  const budget = g.budget && me ? { ...g.budget, company: linkedTo ?? g.budget.company, allowancePesewas: allowanceOf(g.budget, plan.guests), linked: !!linkedTo } : null
  return {
    code: g.code,
    version: g.version,
    planRev: g.planRev,
    theme: g.themeSlug,
    occasion: t?.name ?? 'Your trip',
    tokens: t?.tokens ?? null,
    name: plan.name ?? null,
    // Booked: the booking's day, which staff may have changed since (#753)
    date: booked?.onDate ?? plan.date,
    nights: (booked ? booked.nights : plan.nights) ?? null,
    guests: plan.guests,
    booked: !!booked,
    plan,
    stops,
    town: await planTown(stops.map(s => s.product)),
    total,
    members: members.map(m => ({ id: m.id, firstName: m.firstName, face: faceLetters(m.firstName, allNames), organiser: m.role === 'organiser' })),
    // Booked: nothing is left to decide, and its stop may be gone (#753)
    questions: questions.filter(q => !q.withdrawnAt && (!booked || q.settledOption)).map((q) => {
      const vs = votes.filter(v => v.questionId === q.id)
      const label = plan.stops.find(s => s.product === q.stop)?.label ?? q.options[0]?.label ?? 'This stop'
      const closesAt = q.closesAt?.toISOString() ?? null
      return {
        id: q.id,
        stop: q.stop,
        kind: q.kind as GroupQuestionKind,
        prompt: questionPrompt(q.kind as GroupQuestionKind, label),
        options: q.options.map(o => ({ ...o, voters: vs.filter(v => v.option === o.id).map(v => v.memberId) })),
        either: vs.filter(v => v.option === 'either').map(v => v.memberId),
        leading: tally(q.options, vs).leading,
        closesAt,
        open: questionOpen({ settledOption: q.settledOption, withdrawn: !!q.withdrawnAt, closesAt }, now),
        settledOption: q.settledOption,
        mine: me ? (vs.find(v => v.memberId === me.id)?.option ?? null) : null
      }
    }),
    // Newest 300, shown oldest first; each says which stop it belongs to, also once its question is settled or taken back
    comments: comments.reverse().map(c => ({ id: c.id, target: c.target, stop: commentStop(c.target), memberId: c.memberId, firstName: c.memberId ? (names.get(c.memberId) ?? 'Guest') : 'Guest', body: c.body, at: c.at.toISOString() })),
    suggestions: suggestions.map(s => ({ ...s, firstName: s.memberId ? (names.get(s.memberId) ?? 'Guest') : 'Guest' })),
    me: me ? { id: me.id, firstName: me.firstName, organiser: me.role === 'organiser' } : null,
    joinCode: joinCodeOn(),
    roster: roster.map(r => ({
      id: r.id,
      firstName: r.firstName,
      face: faceLetters(r.firstName, rosterNames),
      memberId: r.memberId,
      skips: r.skips,
      // A note is for the organisers: they, the person and whoever put them on read it; other members and readers don't
      note: me && mayEdit(r, me) ? r.note : null,
      partPesewas: parts ? parts.parts[r.id] ?? null : null,
      // Over the team's allowance (#103, D219): what this person would pay themselves; 0 within it, null with no budget or prices
      overPesewas: parts && budget ? Math.max(0, (parts.parts[r.id] ?? 0) - budget.allowancePesewas) : null,
      canEdit: !!me && mayEdit(r, me)
    })),
    budget,
    flights,
    unnamed: { places: Math.max(0, plan.guests - roster.length), pesewas: parts && plan.guests > roster.length ? parts.unnamedPesewas : null },
    plannerPlan: plannerView(plan) as GroupPlanBody,
    wishes: me ? (g.wishes ?? []).map(({ at, text }) => ({ at, text })) : [],
    skippable: plan.stops.map(s => s.product).filter(p => !stays.has(p) && (!booked || stops.some(s => s.product === p))),
    myPlace: me ? (roster.find(r => r.memberId === me.id)?.id ?? null) : null,
    booking: await bookingFor(g, me),
    surprise: g.surprise ? { ...g.surprise, openBefore: g.surprise.openBefore ?? GROUP_RULES.defaults.surpriseOpenBeforeMinutes, link: me?.role === 'organiser' ? g.surpriseCode : null, hasPhone: !!g.surprisePhoneKey } : null,
    surpriseOpensBefore: (await rulesNow(GROUP_RULES)).surpriseOpenBeforeMinutes,
    hunt: me ? await huntOnPlan(g.id) : null,
    open: await openViewOf(g, me),
    ask: null,
    joinBy: g.joinBy === 'ask' ? 'ask' : 'link',
    reward: me ? await organiserRewardView(db, { booked: held, day, company: !!g.budget, organisers: members.filter(m => m.role === 'organiser').length, me }) : null,
    door: me?.role === 'organiser' ? await doorOf(g) : null,
    locked: false
  }
}

/**
 * A surprise plan for someone with the link but no token: no name, date,
 * stops, prices, people or comments; the occasion stays generic and the
 * page's look plain. Joining still works (and the guest of honour's number
 * can't join, D180).
 */
function lockedView(g: GroupRow): GroupView {
  return {
    code: g.code,
    version: g.version,
    planRev: 0,
    theme: '',
    occasion: 'A plan shared with you',
    tokens: null,
    name: null,
    date: '',
    nights: null,
    guests: 0,
    booked: false,
    plan: { theme: '', date: '', guests: 0, stops: [] },
    stops: [],
    town: null,
    total: null,
    members: [],
    questions: [],
    comments: [],
    suggestions: [],
    me: null,
    joinCode: joinCodeOn(),
    roster: [],
    budget: null,
    unnamed: { places: 0, pesewas: null },
    plannerPlan: { theme: '', date: '', guests: 0, stops: [] },
    wishes: [],
    skippable: [],
    myPlace: null,
    booking: null,
    surprise: null,
    surpriseOpensBefore: 0,
    flights: null,
    hunt: null,
    open: null,
    ask: null,
    joinBy: g.joinBy === 'ask' ? 'ask' : 'link',
    reward: null,
    door: null,
    locked: true
  }
}

/** What the guest of honour's link shows now (D180); null when the plan isn't a surprise any more */
export async function surpriseFor(g: GroupRow, now = new Date()): Promise<SurpriseView | null> {
  if (!g.surprise || g.forgottenAt) return null
  const booked = await bookedDay(g.id)
  const stops = await planStops(g.plan, g.id, booked)
  // The minutes the surprise was made with (#662, D276); one made before has none: the default then
  return surpriseView(g.surprise, { date: booked?.onDate ?? g.plan.date, stops, pickup: meetPoint(stops)?.time ?? null }, now, g.surprise.openBefore)
}

/* ----- Forgetting (D160) ----- */

export const GROUP_FORGET_QUEUE = 'groups.forget'

/**
 * Every group whose trip ended longer ago than the days it was shared under
 * (60 by default, #664, D282): members and the people
 * on the list become "Guest" with no phone, token, flights, choices or note, comments
 * are emptied, the wishes for the host cleared (#868), codes older than a
 * day go. The plan's stops stay (no personal data). Counts only.
 */
export async function forgetOldGroups(today = new Date()): Promise<{ groups: number, members: number, codes: number }> {
  const db = getAdminDB()
  const eras = await retentionEras()
  const cutoff = (days: number) => new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10)
  const ended = await db.select({ id: groupPlan.id, endsOn: groupPlan.endsOn, createdAt: groupPlan.createdAt }).from(groupPlan)
    .where(and(lt(groupPlan.endsOn, cutoff(Math.min(...eras.map(e => e.rules.planDays)))), isNull(groupPlan.forgottenAt)))
  const old = ended.filter(g => g.endsOn < cutoff(eraAt(eras, g.createdAt).planDays))
  let members = 0
  for (const g of old) {
    await db.transaction(async (tx) => {
      await forgetHunts(tx, g.id)
      const m = await tx.update(groupMember).set({ firstName: 'Guest', phone: null, tokenHash: null, flights: null, sharePhone: false }).where(eq(groupMember.groupId, g.id)).returning({ id: groupMember.id })
      members += m.length
      await tx.update(groupComment).set({ body: '', deletedAt: new Date() }).where(eq(groupComment.groupId, g.id))
      // The list too (D176): names, choices and notes go; the stops stay
      await tx.update(groupTraveller).set({ firstName: 'Guest', note: null, skips: [] }).where(eq(groupTraveller.groupId, g.id))
      // The guest of honour's name, the organisers' words and their link go too (D180)
      await tx.update(groupPlan).set({ forgottenAt: new Date(), surprise: null, surpriseCode: null, surprisePhoneKey: null, wishes: null }).where(eq(groupPlan.id, g.id))
      await endSurpriseInAlbum(tx as never, g.id)
      // And who asked to join, was told no or was taken out (#1130)
      await tx.delete(groupAsk).where(eq(groupAsk.groupId, g.id))
    })
  }
  await forgetOldAsks(today)
  const codes = await db.delete(groupJoinCode).where(lt(groupJoinCode.createdAt, new Date(today.getTime() - 86_400_000))).returning({ id: groupJoinCode.id })
  return { groups: old.length, members, codes: codes.length }
}

/** A plan's wishes without the ones these members wrote (#868, D377): on leaving, and on being forgotten. Null when none are left */
export const wishesWithout = (members: string[]) => sql`(select jsonb_agg(w) from jsonb_array_elements(${groupPlan.wishes}) w where not (coalesce(w->>'by', '') in (${sql.join(members.map(id => sql`${id}`), sql`, `)})))`

/**
 * A member leaving: gone from the group, name and phone forgotten, their
 * votes on undecided questions taken back, their comments kept as "Guest",
 * and off the list of who's coming (D176). People they put on the list stay,
 * but for the ones a member brought to a trip that was open to join.
 * The plan's row is locked so two organisers leaving at once can't both
 * miss the hand-over: the last organiser hands over to the member who
 * joined first (D160). On a trip that was open to join (#892, D416) the
 * others came by a public link, so nobody is handed it, and it stops taking
 * people when the one who opened it leaves.
 * `out`: an organiser takes them out (#1065), so their number is kept out too.
 */
export async function leaveGroup(groupId: string, memberId: string, out = false) {
  const db = getAdminDB()
  await db.transaction(async (tx) => {
    const [g] = await tx.select({ plan: groupPlan.plan, openedAt: groupPlan.openedAt, openedBy: groupPlan.openedBy, openNow: groupPlan.openNow }).from(groupPlan).where(eq(groupPlan.id, groupId)).for('update')
    const [me] = await tx.select({ role: groupMember.role, firstName: groupMember.firstName, phone: groupMember.phone, leftAt: groupMember.leftAt }).from(groupMember).where(eq(groupMember.id, memberId))
    if (out) {
      if (!me || me.leftAt) throw createError({ statusCode: 409, statusMessage: 'They have left already.' })
      if (me.role === 'organiser') throw createError({ statusCode: 409, statusMessage: 'They organise this plan too, so only they can leave it.' })
      await keepOut(tx, groupId, me)
    }
    // Off the list too (D176): forgotten like the member, and the group one smaller; if that would leave a
    // stop with nobody on it, their place stays in the group unnamed instead, so leaving never fails
    const before = await rosterOf(tx, groupId)
    // On an open trip the people they brought came with them, so their places open again too (#892); not once it is booked, nor the ones an organiser wrote down
    const brought = !!g?.openedAt && me?.role !== 'organiser' && !(await linkedBooking(tx, groupId))
    const mine = before.filter(r => r.memberId === memberId || (brought && r.addedBy === memberId && !r.memberId)).map(r => r.id)
    if (mine.length && g) {
      await tx.update(groupTraveller).set({ removedAt: new Date(), firstName: 'Guest', note: null, skips: [] }).where(inArray(groupTraveller.id, mine))
      const after = before.filter(r => !mine.includes(r.id))
      const stays = await staysAmong(tx, g.plan.stops.map(s => s.product))
      const smaller = g.openNow ? g.plan.guests : sizeAfter(g.plan.guests, before.length, after.length)
      let next = applyRoster({ ...g.plan, guests: smaller }, after, stays)
      if ('error' in next) next = applyRoster(g.plan, after, stays)
      if ('plan' in next) await tx.update(groupPlan).set({ plan: next.plan as GroupPlanBody }).where(eq(groupPlan.id, groupId))
    }
    await dropHuntPlayers(tx, [memberId])
    await tx.update(groupMember).set({ leftAt: new Date(), firstName: 'Guest', phone: null, tokenHash: null, flights: null, role: 'member', sharePhone: false }).where(eq(groupMember.id, memberId))
    // Their comments go with them (#603, D260): once their number is gone nobody could find, copy or forget those words on request
    await tx.update(groupComment).set({ body: '', deletedAt: new Date() }).where(and(eq(groupComment.memberId, memberId), isNull(groupComment.deletedAt)))
    // And what they asked the host for (#868): they aren't coming; a booking already made keeps its note
    await tx.update(groupPlan).set({ wishes: wishesWithout([memberId]) }).where(and(eq(groupPlan.id, groupId), isNotNull(groupPlan.wishes)))
    if (me?.role === 'organiser') {
      const left = await tx.$count(groupMember, and(eq(groupMember.groupId, groupId), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt)))
      // Whoever opened it is the one who can close it: it takes nobody new without them
      if (g?.openedAt && (!left || g.openedBy === memberId)) await tx.update(groupPlan).set({ openNow: false }).where(eq(groupPlan.id, groupId))
      if (!left && !g?.openedAt) {
        const [next] = await tx.select({ id: groupMember.id }).from(groupMember).where(and(eq(groupMember.groupId, groupId), isNull(groupMember.leftAt))).orderBy(asc(groupMember.createdAt)).limit(1)
        if (next) await tx.update(groupMember).set({ role: 'organiser' }).where(eq(groupMember.id, next.id))
      }
    }
    const undecided = tx.select({ id: groupQuestion.id }).from(groupQuestion).where(and(eq(groupQuestion.groupId, groupId), isNull(groupQuestion.settledOption)))
    await tx.delete(groupVote).where(and(eq(groupVote.memberId, memberId), inArray(groupVote.questionId, undecided)))
    await bump(tx as unknown as ReturnType<typeof getAdminDB>, groupId)
  })
}

/**
 * Who is starting or joining (D161): a first name, a phone, and while the
 * switch is on the SMS code for a Ghana mobile. A number outside Ghana
 * can't be texted yet, so it joins unchecked. 400 for a bad name or number,
 * 403 for a wrong or old code.
 */
export async function checkJoiner(body: { firstName?: unknown, phone?: unknown, code?: unknown } | null): Promise<{ firstName: string, phone: string, checked: boolean }> {
  const firstName = cleanFirstName(body?.firstName)
  if (!firstName) throw createError({ statusCode: 400, statusMessage: 'Give your first name (up to 30 letters).' })
  const phone = groupPhone(body?.phone)
  if (!phone) throw createError({ statusCode: 400, statusMessage: 'Give a phone number, like 024 555 0199.' })
  if (!joinCodeOn() || !ghanaMobile(phone)) return { firstName, phone, checked: false }
  if (!(await useJoinCode(phone, String(body?.code ?? '').trim()))) throw createError({ statusCode: 403, statusMessage: WRONG_CODE })
  return { firstName, phone, checked: true }
}
