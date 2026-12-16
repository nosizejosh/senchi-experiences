import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { groupComment, groupJoinCode, groupMember, groupPlan, groupQuestion, groupSuggestion, groupVote, product, theme, type GroupPlanBody } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { gsmText, sendSms, ghanaMobile } from '~~/server/utils/sms'
import { normaliseAddress } from '~~/server/utils/outbox'
import { layoutDay, type LayoutStop, type StopKind } from '../../../catalogue/shared/utils/dayLayout'
import { planDay, planRequest } from '../../../catalogue/server/utils/planQuote'
import { meetPoint, tripStops, type TripStop } from '../../../booking/shared/utils/tripCard'
import { GROUP_CODE_ALPHABET, GROUP_MEMBER_HEADER, cleanFirstName, faceLetters, questionOpen, questionPrompt, tally, type GroupOptionShape, type GroupQuestionKind } from '../../shared/utils/groupPlan'
import { surpriseView, type GroupSurprise, type SurpriseView } from '../../shared/utils/surprise'

/**
 * Shared trip plans (#99, D160, D161). Everything the group routes share:
 * the join-code switch, codes and tokens, finding the member behind a
 * request, the SMS code, and the view the page shows. Phones are never
 * returned or logged; logs carry the group's code and counts only.
 */

/** D161: the SMS code is asked for unless NUXT_GROUP_JOIN_CODE=false (read per request, so a Railway change needs a restart, not a release) */
export const joinCodeOn = (env: Record<string, string | undefined> = process.env) => String(env.NUXT_GROUP_JOIN_CODE ?? 'true').trim().toLowerCase() !== 'false'

/** Members and their comments are forgotten this long after the trip's last day (D160) */
export const FORGET_AFTER_DAYS = 60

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
export const WRONG_CODE = 'That code didn\'t work. Check the text, or ask for a new code.'

export const notFound = () => createError({ statusCode: 404, statusMessage: 'This plan isn\'t here any more' })

export type GroupRow = typeof groupPlan.$inferSelect
export type MemberRow = typeof groupMember.$inferSelect

/** The group behind a link's code; 404 once forgotten or 60 days past the trip */
export async function loadGroup(code: string): Promise<GroupRow> {
  const [g] = await getAdminDB().select().from(groupPlan).where(eq(groupPlan.code, code)).limit(1)
  if (!g || g.forgottenAt) throw notFound()
  if (Date.parse(`${g.endsOn}T23:59:59Z`) + FORGET_AFTER_DAYS * 86_400_000 < Date.now()) throw notFound()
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
 */
export async function checkPlan(input: unknown): Promise<GroupPlanBody> {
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
  await planDay(parsed.data)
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

/* ----- The SMS code (D161) ----- */

const CODE_MINUTES = 10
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
  await db.insert(groupJoinCode).values({ phoneHash: phoneKey(phone), codeHash: codeKey(phone, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) })
  // The words come from the database (the occasion's name), never from the request, so nobody can text their own message
  // A surprise plan's text says only "a plan" (D180)
  const r = await sendSms(phone, gsmText(`${code} is your code to plan ${occasion ? `a ${occasion}` : 'a trip'} together. It works for ${CODE_MINUTES} minutes.`), 'Group plan code')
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

/* ----- What the page shows ----- */

export interface GroupViewStop extends TripStop {
  amountPesewas: number | null
  unitPricePesewas: number | null
  units: number | null
  unitLabel: string | null
  availability: string | null
  startTimes: string[]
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
  plan: GroupPlanBody
  stops: GroupViewStop[]
  total: { totalPesewas: number | null, pricedTotalPesewas: number, perPersonPesewas: number | null, toConfirm: number } | null
  members: Array<{ id: string, firstName: string, face: string, organiser: boolean }>
  questions: GroupViewQuestion[]
  comments: Array<{ id: string, target: string, stop: string | null, memberId: string | null, firstName: string, body: string, at: string }>
  suggestions: Array<{ id: string, product: string, label: string, memberId: string | null, firstName: string }>
  me: { id: string, firstName: string, organiser: boolean } | null
  joinCode: boolean
  /**
   * Surprise mode (#134, D180). Members see the settings; organisers also
   * get the guest of honour's link code. Null when not a surprise.
   */
  surprise: (GroupSurprise & { link: string | null, hasPhone: boolean }) | null
  /** A surprise plan asked for without a member's token: nothing of the plan is in this answer */
  locked: boolean
}

/** The plan's stops laid out on the day as the planner would, each with its date, time and meeting point */
export async function planStops(plan: GroupPlanBody): Promise<TripStop[]> {
  const db = getAdminDB()
  const slugs = plan.stops.map(s => s.product)
  const products = slugs.length ? await db.select({ slug: product.slug, kind: product.kind, durationMinutes: product.durationMinutes, meetingPoint: product.meetingPoint }).from(product).where(and(inArray(product.slug, slugs), eq(product.status, 'published'))) : []
  const bySlug = new Map(products.map(p => [p.slug, p]))
  const layout: LayoutStop[] = plan.stops.map(s => ({
    product: s.product,
    label: s.label,
    kind: (bySlug.get(s.product)?.kind ?? null) as StopKind | null,
    durationMinutes: bySlug.get(s.product)?.durationMinutes ?? null,
    ...(s.at ? { at: s.at } : {}),
    ...(s.day ? { day: s.day } : {})
  }))
  return tripStops(layoutDay(layout, { nights: plan.nights }), plan.date, Object.fromEntries(plan.stops.map(s => [s.product, bySlug.get(s.product)?.meetingPoint ?? null])))
}

/** Everything the group page needs, for whoever is asking (`me` null for a reader) */
export async function groupView(g: GroupRow, me: MemberRow | null): Promise<GroupView> {
  // A surprise plan shows nothing of itself to someone who hasn't joined: the guest of honour may have the link (D180)
  if (g.surprise && !me) return lockedView(g)
  const db = getAdminDB()
  const plan = g.plan
  const [[t], members, questions, comments, suggestions] = await Promise.all([
    db.select({ name: theme.name, tokens: theme.tokens }).from(theme).where(eq(theme.slug, g.themeSlug)).limit(1),
    db.select({ id: groupMember.id, firstName: groupMember.firstName, role: groupMember.role }).from(groupMember).where(and(eq(groupMember.groupId, g.id), isNull(groupMember.leftAt))).orderBy(asc(groupMember.createdAt)),
    db.select().from(groupQuestion).where(eq(groupQuestion.groupId, g.id)).orderBy(asc(groupQuestion.createdAt)),
    db.select({ id: groupComment.id, target: groupComment.target, memberId: groupComment.memberId, body: groupComment.body, at: groupComment.createdAt }).from(groupComment).where(and(eq(groupComment.groupId, g.id), isNull(groupComment.deletedAt))).orderBy(desc(groupComment.createdAt)).limit(300),
    db.select({ id: groupSuggestion.id, product: groupSuggestion.product, label: groupSuggestion.label, memberId: groupSuggestion.memberId }).from(groupSuggestion).where(and(eq(groupSuggestion.groupId, g.id), eq(groupSuggestion.status, 'open'))).orderBy(asc(groupSuggestion.createdAt))
  ])
  const names = new Map(members.map(m => [m.id, m.firstName]))
  // Only people still in the plan count (D160: someone who leaves is forgotten at once)
  const votes = (questions.length ? await db.select({ questionId: groupVote.questionId, memberId: groupVote.memberId, option: groupVote.option }).from(groupVote).where(inArray(groupVote.questionId, questions.map(q => q.id))) : []).filter(v => names.has(v.memberId))
  const allNames = members.map(m => m.firstName)

  // Prices and times, as the planner would show them; a plan that can't be priced now still shows its stops
  let quoteLines = new Map<string, { amountPesewas: number | null, unitPricePesewas: number | null, units: number | null, unitLabel: string, availability: string, startTimes: string[] }>()
  let total: GroupView['total'] = null
  try {
    const parsed = planRequest.parse({ theme: plan.theme, date: plan.date, guests: plan.guests, ...(plan.nights ? { nights: plan.nights } : {}), stops: plan.stops.map(s => (s.day || s.guests) ? { product: s.product, ...(s.day ? { day: s.day } : {}), ...(s.guests ? { guests: s.guests } : {}) } : s.product) })
    const { quote } = await planDay(parsed)
    quoteLines = new Map(quote.lines.map(l => [l.product, { amountPesewas: l.amountPesewas, unitPricePesewas: l.unitPricePesewas, units: l.units, unitLabel: l.unitLabel, availability: l.availability, startTimes: l.startTimes }]))
    total = { totalPesewas: quote.totalPesewas ?? null, pricedTotalPesewas: quote.pricedTotalPesewas, perPersonPesewas: quote.perPersonPesewas ?? null, toConfirm: quote.lines.filter(l => l.amountPesewas == null).length }
  }
  catch { /* a past date or a stop no longer offered: shown without prices */ }

  const laid = await planStops(plan)
  const stops: GroupViewStop[] = laid.map(s => {
    const l = quoteLines.get(s.product)
    return { ...s, amountPesewas: l?.amountPesewas ?? null, unitPricePesewas: l?.unitPricePesewas ?? null, units: l?.units ?? null, unitLabel: l?.unitLabel ?? null, availability: l?.availability ?? null, startTimes: l?.startTimes ?? [] }
  })

  // A question's comments stay with its stop; after a swap, with the stop that took its place
  const questionStop = new Map(questions.map((q) => {
    const swapped = q.kind === 'swap' && q.settledOption ? q.options.find(o => o.id === q.settledOption)?.product : null
    return [q.id, swapped ?? q.stop]
  }))
  const commentStop = (target: string) => target.startsWith('stop:') ? target.slice(5) : (questionStop.get(target.slice(9)) ?? null)

  const now = Date.now()
  return {
    code: g.code,
    version: g.version,
    planRev: g.planRev,
    theme: g.themeSlug,
    occasion: t?.name ?? 'Your trip',
    tokens: t?.tokens ?? null,
    name: plan.name ?? null,
    date: plan.date,
    nights: plan.nights ?? null,
    guests: plan.guests,
    plan,
    stops,
    total,
    members: members.map(m => ({ id: m.id, firstName: m.firstName, face: faceLetters(m.firstName, allNames), organiser: m.role === 'organiser' })),
    questions: questions.filter(q => !q.withdrawnAt).map((q) => {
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
    surprise: g.surprise ? { ...g.surprise, link: me?.role === 'organiser' ? g.surpriseCode : null, hasPhone: !!g.surprisePhoneKey } : null,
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
    plan: { theme: '', date: '', guests: 0, stops: [] },
    stops: [],
    total: null,
    members: [],
    questions: [],
    comments: [],
    suggestions: [],
    me: null,
    joinCode: joinCodeOn(),
    surprise: null,
    locked: true
  }
}

/** What the guest of honour's link shows now (D180); null when the plan isn't a surprise any more */
export async function surpriseFor(g: GroupRow, now = new Date()): Promise<SurpriseView | null> {
  if (!g.surprise || g.forgottenAt) return null
  const stops = await planStops(g.plan)
  return surpriseView(g.surprise, { date: g.plan.date, stops, pickup: meetPoint(stops)?.time ?? null }, now)
}

/* ----- Forgetting (D160) ----- */

export const GROUP_FORGET_QUEUE = 'groups.forget'

/**
 * Every group whose trip ended more than 60 days ago: members become
 * "Guest" with no phone or token, comments are emptied, codes older than a
 * day go. The plan's stops stay (no personal data). Counts only.
 */
export async function forgetOldGroups(today = new Date()): Promise<{ groups: number, members: number, codes: number }> {
  const db = getAdminDB()
  const cutoff = new Date(today.getTime() - FORGET_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10)
  const old = await db.select({ id: groupPlan.id }).from(groupPlan).where(and(lt(groupPlan.endsOn, cutoff), isNull(groupPlan.forgottenAt)))
  let members = 0
  for (const g of old) {
    await db.transaction(async (tx) => {
      const m = await tx.update(groupMember).set({ firstName: 'Guest', phone: null, tokenHash: null }).where(eq(groupMember.groupId, g.id)).returning({ id: groupMember.id })
      members += m.length
      await tx.update(groupComment).set({ body: '', deletedAt: new Date() }).where(eq(groupComment.groupId, g.id))
      // The guest of honour's name, the organisers' words and their link go too (D180)
      await tx.update(groupPlan).set({ forgottenAt: new Date(), surprise: null, surpriseCode: null, surprisePhoneKey: null }).where(eq(groupPlan.id, g.id))
    })
  }
  const codes = await db.delete(groupJoinCode).where(lt(groupJoinCode.createdAt, new Date(today.getTime() - 86_400_000))).returning({ id: groupJoinCode.id })
  return { groups: old.length, members, codes: codes.length }
}

/**
 * A member leaving: gone from the group, name and phone forgotten, their
 * votes on undecided questions taken back, their comments kept as "Guest".
 * The plan's row is locked so two organisers leaving at once can't both
 * miss the hand-over: the last organiser hands over to the member who
 * joined first (D160).
 */
export async function leaveGroup(groupId: string, memberId: string) {
  const db = getAdminDB()
  await db.transaction(async (tx) => {
    await tx.select({ id: groupPlan.id }).from(groupPlan).where(eq(groupPlan.id, groupId)).for('update')
    const [me] = await tx.select({ role: groupMember.role }).from(groupMember).where(eq(groupMember.id, memberId))
    await tx.update(groupMember).set({ leftAt: new Date(), firstName: 'Guest', phone: null, tokenHash: null, role: 'member' }).where(eq(groupMember.id, memberId))
    if (me?.role === 'organiser') {
      const left = await tx.$count(groupMember, and(eq(groupMember.groupId, groupId), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt)))
      if (!left) {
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
