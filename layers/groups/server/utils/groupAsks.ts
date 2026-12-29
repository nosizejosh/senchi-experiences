import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lt, ne, or } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { groupAsk, groupMember, groupPlan, messageLog } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { usePgBoss } from '~~/server/plugins/pgboss'
import type { LogTarget } from '~~/server/utils/messageLog'
import { notifyGuest } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ghanaMobile, gsmText } from '~~/server/utils/sms'
import { whatsappOn } from '~~/server/utils/whatsapp'
import { trace } from '../../../activity/server/utils/trace'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { logLedger } from '../../../messaging/server/utils/notices'
import { openPrice, type OpenPrice } from '../../../organisers/server/utils/openTrips'
import { huntJoined } from '../../../trails/server/utils/huntPeople'
import { GROUP_MEMBER_HEADER } from '../../shared/utils/groupPlan'
import { planNews, type PlanNews } from '../../shared/utils/groupNews'
import { GROUP_RULES } from '../../shared/utils/groupRules'
import { bump, hashToken, isGuestOfHonour, phoneKey, WRONG_CODE, type GroupRow } from './groupData'

/**
 * Asking to join a shared plan (#1130, D428), and being taken out of one
 * (#1065). A plan on "Ask to join" shows someone outside its day alone; they
 * ask with a first name, a code to their phone and a line if they like; an
 * organiser lets them in or says not this time, and a no holds for that number
 * on that plan. Numbers are never returned or logged.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type AskRow = typeof groupAsk.$inferSelect
const refuse = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })

/** Said only once a code showed the number is theirs, and the same whether an organiser said no or took them out */
export const NOT_FOR_YOU = 'The organisers have closed this plan to you. If that looks wrong, ask them.'
/**
 * For a number no code was sent to (outside Ghana, or with codes off): one
 * answer whether it is in the plan, waiting or was told no, so typing
 * somebody's number doesn't say which
 */
export const NOT_FROM_HERE = 'I can\'t check that number from here. If you\'ve opened or asked to join this plan before, use that phone, or ask an organiser to help.'
/** A surprise plan from its first day (D258) */
export const SURPRISE_STARTED = 'The day has started, so this surprise takes no one new. If you are on the trip, ask an organiser to add you by name.'
export const surpriseStarted = (g: Pick<GroupRow, 'surprise' | 'onDate'>) => !!g.surprise && new Date().toISOString().slice(0, 10) >= g.onDate

/** People have to ask: a plan on Ask to join, but for a tour organiser's trip, which has places to take (D416) */
export const asksFirst = (g: Pick<GroupRow, 'joinBy' | 'openedAt'>) => g.joinBy === 'ask' && !g.openedAt

/** What this phone asked of the plan, by the key it sends as a member would */
export async function askOf(event: H3Event, groupId: string): Promise<AskRow | null> {
  const token = String(getRequestHeader(event, GROUP_MEMBER_HEADER) ?? '')
  if (!/^[\w-]{40,60}$/.test(token)) return null
  const [a] = await getAdminDB().select().from(groupAsk).where(and(eq(groupAsk.groupId, groupId), eq(groupAsk.tokenHash, hashToken(token)))).limit(1)
  return a ?? null
}

/** A no whose name is forgotten. Nobody can type it, as they could "Guest" */
export const NAME_GONE = ''

/** An organiser said no to this number, or took it out. Under the plan's lock */
export async function keptOut(tx: Tx, groupId: string, phone: string): Promise<boolean> {
  return await tx.$count(groupAsk, and(eq(groupAsk.groupId, groupId), eq(groupAsk.phoneKey, phoneKey(phone)), inArray(groupAsk.state, ['declined', 'taken_out']))) > 0
}

/** They have joined by themselves since the plan was opened up: nothing is left to tell them. Under the plan's lock */
export const askOver = (tx: Tx, groupId: string, phone: string) => tx.delete(groupAsk).where(and(eq(groupAsk.groupId, groupId), eq(groupAsk.phoneKey, phoneKey(phone)), eq(groupAsk.state, 'opened')))

/* ----- What the page is given ----- */

export interface AskView {
  /** The first organiser's first name; null on a surprise, which says nothing of itself (D180), or with nobody left to answer */
  organiser: string | null
  price: OpenPrice | null
  /** `full`: as many are waiting as may. `closed`: nobody is left to answer, or a surprise's day has begun */
  state: 'open' | 'full' | 'closed'
  /** What this phone asked, and whether the answer can be sent to its number */
  mine: { firstName: string, state: 'waiting' | 'declined', told: boolean } | null
}
const waitingOn = (db: Db | Tx, groupId: string) => db.$count(groupAsk, and(eq(groupAsk.groupId, groupId), eq(groupAsk.state, 'waiting')))
/** Whether word can reach a number: WhatsApp anywhere, a text in Ghana alone */
const reachable = (phone: string | null) => !!phone && (whatsappOn() || !!ghanaMobile(phone))

/** For someone outside a plan on Ask to join: nothing here says who is in, but for the organiser they ask */
export async function askViewOf(g: GroupRow, mine: AskRow | null): Promise<AskView> {
  const db = getAdminDB()
  const [[first], waiting, rules] = await Promise.all([
    db.select({ firstName: groupMember.firstName }).from(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt))).orderBy(asc(groupMember.createdAt)).limit(1),
    waitingOn(db, g.id),
    rulesNow(GROUP_RULES)
  ])
  return {
    organiser: g.surprise ? null : first?.firstName ?? null,
    price: g.surprise ? null : await openPrice(g),
    state: !first || surpriseStarted(g) ? 'closed' : waiting >= rules.asksWaiting ? 'full' : 'open',
    // Someone taken out reads the same as someone never in: they hear why only by asking again
    mine: mine && (mine.state === 'waiting' || mine.state === 'declined') ? { firstName: mine.firstName, state: mine.state, told: reachable(mine.phone) } : null
  }
}

export interface DoorView {
  /** Waiting to be let in, first come first, with the line each wrote */
  waiting: Array<{ id: string, firstName: string, note: string | null, at: string, /** Word of the answer can reach their number */ told: boolean }>
  /** Said no to, or taken out, while their names are kept: an organiser can change their mind */
  out: Array<{ id: string, firstName: string, state: 'declined' | 'taken_out' }>
}
/** For organisers: who is asking, and who may not join */
export async function doorOf(g: Pick<GroupRow, 'id'>): Promise<DoorView> {
  const rows = await getAdminDB().select({ id: groupAsk.id, firstName: groupAsk.firstName, note: groupAsk.note, state: groupAsk.state, at: groupAsk.createdAt, phone: groupAsk.phone }).from(groupAsk)
    .where(and(eq(groupAsk.groupId, g.id), ne(groupAsk.firstName, NAME_GONE))).orderBy(asc(groupAsk.createdAt)).limit(400)
  return {
    waiting: rows.filter(r => r.state === 'waiting').map(r => ({ id: r.id, firstName: r.firstName, note: r.note, at: r.at.toISOString(), told: reachable(r.phone) })),
    out: rows.flatMap(r => r.state === 'declined' || r.state === 'taken_out' ? [{ id: r.id, firstName: r.firstName, state: r.state }] : [])
  }
}

/* ----- Asking ----- */

/** Before their code is used up: is there anyone to ask, and room to wait? Under the plan's lock it is the last word */
export async function mayAsk(db: Db | Tx, g: Pick<GroupRow, 'id' | 'joinBy' | 'openedAt' | 'surprise' | 'onDate'>) {
  if (!asksFirst(g)) throw refuse(409, 'Anyone with the link can join this plan now. Reload the page and join.', { join: true })
  if (surpriseStarted(g)) throw refuse(403, SURPRISE_STARTED)
  if (!await db.$count(groupMember, and(eq(groupMember.groupId, g.id), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt)))) throw refuse(409, 'Nobody is looking after this plan any more, so there is no one to ask.')
  if (await waitingOn(db, g.id) >= (await rulesNow(GROUP_RULES)).asksWaiting) throw refuse(409, 'A lot of people have asked already. Try again tomorrow.')
}

/**
 * Someone asks. Answers whether they were in the plan already (another phone:
 * they are back in, with the new key) or now wait for an organiser.
 */
export async function askToJoin(g: GroupRow, who: { firstName: string, phone: string, checked: boolean, note: string | null }, token: string): Promise<{ in: boolean }> {
  const { asksEach } = await rulesNow(GROUP_RULES)
  const key = phoneKey(who.phone)
  const out = await getAdminDB().transaction(async (tx) => {
    const [now] = await tx.select({ id: groupPlan.id, joinBy: groupPlan.joinBy, openedAt: groupPlan.openedAt, surprise: groupPlan.surprise, surprisePhoneKey: groupPlan.surprisePhoneKey, onDate: groupPlan.onDate }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
    if (!now) throw refuse(404, 'This plan isn\'t here any more')
    // Told what a wrong code is told, so nothing says why (D180)
    if (isGuestOfHonour(now, key)) throw refuse(403, WRONG_CODE)
    const [had] = await tx.select({ id: groupMember.id }).from(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.phone, who.phone), isNull(groupMember.leftAt))).limit(1)
    if (had) {
      if (!who.checked) throw refuse(409, NOT_FROM_HERE)
      await tx.update(groupMember).set({ firstName: who.firstName, tokenHash: hashToken(token), phoneChecked: true }).where(eq(groupMember.id, had.id))
      await bump(tx as never, g.id)
      return { in: true, first: false }
    }
    const [was] = await tx.select().from(groupAsk).where(and(eq(groupAsk.groupId, g.id), eq(groupAsk.phoneKey, key))).limit(1)
    if (was && (was.state === 'declined' || was.state === 'taken_out')) throw who.checked ? refuse(403, NOT_FOR_YOU) : refuse(409, NOT_FROM_HERE)
    if (was?.state === 'waiting') {
      // Asked again from another phone, or to say it better: the same place in the line. A number nobody checked can't take over somebody's
      if (!who.checked) throw refuse(409, NOT_FROM_HERE)
      await tx.update(groupAsk).set({ firstName: who.firstName, note: who.note, tokenHash: hashToken(token) }).where(eq(groupAsk.id, was.id))
      await bump(tx as never, g.id)
      return { in: false, first: false }
    }
    await mayAsk(tx, now)
    // A trip that is over answers nobody: its requests don't count
    const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(groupAsk).innerJoin(groupPlan, eq(groupPlan.id, groupAsk.groupId))
      .where(and(eq(groupAsk.phoneKey, key), eq(groupAsk.state, 'waiting'), gte(groupPlan.endsOn, new Date().toISOString().slice(0, 10))))
    if (n >= asksEach) throw refuse(409, `You're waiting to hear about ${asksEach === 1 ? 'another plan' : `${asksEach} other plans`}. Wait for an answer, or take one back.`)
    // `opened` and not told yet, and now it is Ask to join again: a new request in its place
    if (was) await tx.delete(groupAsk).where(eq(groupAsk.id, was.id))
    await tx.insert(groupAsk).values({ groupId: g.id, firstName: who.firstName, note: who.note, phone: who.phone, phoneChecked: who.checked, phoneKey: key, tokenHash: hashToken(token) })
    await bump(tx as never, g.id)
    return { in: false, first: true }
  })
  if (out.first) await tellOrganisersSoon(g.id)
  return { in: out.in }
}

/** They take their request back: nothing of it is kept */
export async function takeBackAsk(a: AskRow) {
  const gone = await getAdminDB().delete(groupAsk).where(and(eq(groupAsk.id, a.id), eq(groupAsk.state, 'waiting'))).returning({ id: groupAsk.id })
  if (!gone.length) throw refuse(409, 'The organisers have answered already. Reload the page.')
  await bump(getAdminDB(), a.groupId)
}

/* ----- What organisers do ----- */

/** Who can join, from now on. Opened to anyone with the link, those waiting are told they can join by themselves */
export async function setJoinBy(g: GroupRow, by: 'link' | 'ask') {
  if (g.openedAt) throw refuse(409, 'People take a place on this trip by its link. Its places are under Let people join.')
  const opened = await getAdminDB().transaction(async (tx) => {
    const [was] = await tx.select({ joinBy: groupPlan.joinBy }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
    if (!was || was.joinBy === by) return null
    await tx.update(groupPlan).set({ joinBy: by }).where(eq(groupPlan.id, g.id))
    await bump(tx as never, g.id)
    return by === 'link' ? await openedUp(tx, g.id) : []
  })
  if (!opened) return
  await trace({ action: 'group.join_changed', level: 'platform', facts: { group: g.id, how: by } })
  for (const id of opened) await tellOpened(g.id, id)
}
export const tellOpened = (group: string, about: string) => tell({ kind: 'plan_opened', group, about })
/** Everyone waiting on a plan that needs no yes any more; answers whom to tell */
export async function openedUp(tx: Tx, groupId: string): Promise<string[]> {
  return (await tx.update(groupAsk).set({ state: 'opened', tokenHash: null, note: null, decidedAt: new Date() }).where(and(eq(groupAsk.groupId, groupId), eq(groupAsk.state, 'waiting'))).returning({ id: groupAsk.id })).map(r => r.id)
}

/** Lets someone in: a member from now on, by the phone that asked */
export async function letIn(g: GroupRow, askId: string) {
  // Read before the plan's row is locked, as joining does (#748)
  const { membersMax } = await rulesNow(GROUP_RULES)
  const member = await getAdminDB().transaction(async (tx) => {
    const [now] = await tx.select({ surprise: groupPlan.surprise, surprisePhoneKey: groupPlan.surprisePhoneKey, onDate: groupPlan.onDate }).from(groupPlan).where(eq(groupPlan.id, g.id)).for('update')
    // Taken with one statement: a request answered, taken back or forgotten at the same moment lets nobody in
    const [a] = await tx.delete(groupAsk).where(and(eq(groupAsk.id, askId), eq(groupAsk.groupId, g.id), eq(groupAsk.state, 'waiting'))).returning()
    if (!now || !a?.phone) throw refuse(409, 'They took it back, or another organiser has answered.')
    // They asked before it was their surprise (D180)
    if (isGuestOfHonour(now, a.phoneKey)) throw refuse(409, 'That\'s the number this surprise is for, so they can\'t be let in.')
    if (surpriseStarted(now)) throw refuse(409, SURPRISE_STARTED)
    if (await tx.$count(groupMember, and(eq(groupMember.groupId, g.id), isNull(groupMember.leftAt))) >= membersMax) throw refuse(409, `This plan is full: it takes ${membersMax} people.`)
    const [m] = await tx.insert(groupMember).values({ groupId: g.id, firstName: a.firstName, phone: a.phone, phoneChecked: a.phoneChecked, tokenHash: a.tokenHash }).returning({ id: groupMember.id })
    await huntJoined(tx, g.id)
    return m!.id
  })
  await trace({ action: 'group.let_in', level: 'platform', facts: { group: g.id } })
  await tell({ kind: 'plan_let_in', group: g.id, about: member })
}

/** Not this time: that number can't ask again on this plan */
export async function notThisTime(g: GroupRow, askId: string) {
  const [a] = await getAdminDB().update(groupAsk).set({ state: 'declined', decidedAt: new Date() }).where(and(eq(groupAsk.id, askId), eq(groupAsk.groupId, g.id), eq(groupAsk.state, 'waiting'))).returning({ id: groupAsk.id })
  if (!a) throw refuse(409, 'They took it back, or another organiser has answered.')
  await trace({ action: 'group.not_this_time', level: 'platform', facts: { group: g.id } })
  await tell({ kind: 'plan_not_this_time', group: g.id, about: a.id })
}

/** A no, or having taken someone out, is lifted: they may join or ask again. It lets nobody in by itself */
export async function allowAgain(g: GroupRow, askId: string) {
  const gone = await getAdminDB().delete(groupAsk).where(and(eq(groupAsk.id, askId), eq(groupAsk.groupId, g.id), inArray(groupAsk.state, ['declined', 'taken_out']))).returning({ id: groupAsk.id })
  if (!gone.length) throw refuse(409, 'That changed just now. Look again.')
  await trace({ action: 'group.allowed_again', level: 'platform', facts: { group: g.id } })
}

/** Someone an organiser takes out (#1065): the block that stops the same number joining or asking again. Inside leaving's transaction */
export async function keepOut(tx: Tx, groupId: string, m: { firstName: string, phone: string | null }) {
  if (!m.phone) return
  const row = { state: 'taken_out' as const, firstName: m.firstName, note: null, phone: null, tokenHash: null, decidedAt: new Date() }
  await tx.insert(groupAsk).values({ groupId, phoneKey: phoneKey(m.phone), ...row }).onConflictDoUpdate({ target: [groupAsk.groupId, groupAsk.phoneKey], set: row })
}

/* ----- Telling people (D88, D148) ----- */

export const GROUP_ASKS_QUEUE = 'groups.asks'
export const GROUP_TELL_QUEUE = 'groups.tell'
/** `about`: the request, or the member once let in. `to`: the organiser told of new requests */
export interface GroupTell { kind: PlanNews, group: string, about: string, to?: string }

/** Queues word to one person; never throws, since the page shows it either way */
async function tell(t: GroupTell): Promise<void> {
  try {
    await (await usePgBoss()).send(GROUP_TELL_QUEUE, t, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  }
  catch {
    console.error(`[groups] ${t.kind} wasn't queued: it shows on the plan only`)
  }
}
/** The organisers hear some minutes after the first request, once for all that came by then */
async function tellOrganisersSoon(groupId: string): Promise<void> {
  try {
    const { asksGapMinutes } = await rulesNow(GROUP_RULES)
    // One waiting job a plan (the queue's policy): the requests after the first join its message
    await (await usePgBoss()).send(GROUP_ASKS_QUEUE, { group: groupId }, { singletonKey: groupId, startAfter: asksGapMinutes * 60, retryLimit: 4, retryDelay: 60 })
  }
  catch {
    console.error('[groups] word of a request wasn\'t queued: it shows on the plan only')
  }
}

/**
 * The requests nobody has been told of go to each organiser as one message,
 * and the next no sooner than a while after it, or asking and taking it back
 * over and over would text them each time. Answers how many organisers are sent one
 */
export async function tellOrganisers(groupId: string): Promise<number> {
  const db = getAdminDB()
  const organisers = await db.select({ id: groupMember.id }).from(groupMember).where(and(eq(groupMember.groupId, groupId), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt)))
  if (!organisers.length) return 0
  const apart = (await rulesNow(GROUP_RULES)).asksApartMinutes * 60_000
  const [last] = await db.select({ at: messageLog.createdAt }).from(messageLog)
    .where(and(eq(messageLog.kind, 'plan_asked'), gt(messageLog.createdAt, new Date(Date.now() - apart)), or(...organisers.map(o => like(messageLog.subject, `%:${o.id}`))))).orderBy(desc(messageLog.createdAt)).limit(1)
  if (last) {
    await (await usePgBoss()).send(GROUP_ASKS_QUEUE, { group: groupId }, { singletonKey: groupId, startAfter: Math.ceil((last.at.getTime() + apart - Date.now()) / 1000) + 1, retryLimit: 4, retryDelay: 60 })
    return 0
  }
  const fresh = await db.update(groupAsk).set({ toldAt: new Date() }).where(and(eq(groupAsk.groupId, groupId), eq(groupAsk.state, 'waiting'), isNull(groupAsk.toldAt))).returning({ id: groupAsk.id })
  if (!fresh.length) return 0
  const about = fresh.map(f => f.id).sort()[0]!
  for (const o of organisers) await tell({ kind: 'plan_asked', group: groupId, about, to: o.id })
  return organisers.length
}

/**
 * Sends one of them, looked at again as it goes: an organiser who left, a
 * request answered or taken back meanwhile, or a plan forgotten brings
 * nothing. The words name nobody and nothing they wrote: a phone's screen is
 * read by whoever is beside it (D410).
 */
export async function sendGroupNews(t: GroupTell): Promise<string> {
  const db = getAdminDB()
  const [g] = await db.select({ code: groupPlan.code, onDate: groupPlan.onDate, surprise: groupPlan.surprise, forgottenAt: groupPlan.forgottenAt }).from(groupPlan).where(eq(groupPlan.id, t.group)).limit(1)
  const nothing = `${t.kind}: nothing to say any more`
  if (!g || g.forgottenAt) return nothing
  let phone: string | null | undefined
  let people = 0
  if (t.kind === 'plan_asked') {
    people = await waitingOn(db, t.group)
    phone = people ? (await db.select({ phone: groupMember.phone }).from(groupMember).where(and(eq(groupMember.id, t.to!), eq(groupMember.role, 'organiser'), isNull(groupMember.leftAt))).limit(1))[0]?.phone : null
  }
  else if (t.kind === 'plan_let_in') phone = (await db.select({ phone: groupMember.phone }).from(groupMember).where(and(eq(groupMember.id, t.about), isNull(groupMember.leftAt))).limit(1))[0]?.phone
  else phone = (await db.select({ phone: groupAsk.phone }).from(groupAsk).where(and(eq(groupAsk.id, t.about), eq(groupAsk.state, t.kind === 'plan_opened' ? 'opened' : 'declined'))).limit(1))[0]?.phone
  if (!phone) return nothing
  const s = receiptSettings()
  const m = planNews(t.kind, { brand: s.brand, base: s.base, code: g.code, date: g.surprise ? null : g.onDate, people })
  const subject = t.to ? `${t.about}:${t.to}` : t.about
  const target: LogTarget = { bookingId: null, code: '', audience: null, kind: t.kind, subject }
  const smsMissing = s.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  const { summary } = await notifyGuest({
    kind: t.kind,
    subject,
    booking: { id: null, code: '', contactEmail: null, contactPhone: phone },
    payer: { isOrganiser: true, email: null, phone: null },
    ledger: logLedger(target),
    content: {
      whatsapp: () => m.template,
      sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: 'Shared plan news' },
      email: () => ({ missing: ['an email address'] })
    }
  })
  return summary
}

/* ----- Forgetting ----- */

/**
 * Nightly, with the plans' own forgetting: a no and someone taken out lose
 * their name and line some days on (the block stays, by the number's keyed
 * hash). A number goes a day after its answer: until then a text may still
 * have to stand in for a WhatsApp message that wasn't delivered (D299).
 */
export async function forgetOldAsks(now = new Date()): Promise<number> {
  const db = getAdminDB()
  const { asksKeptDays } = await rulesNow(GROUP_RULES)
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000)
  const names = await db.update(groupAsk).set({ firstName: NAME_GONE, note: null, phone: null, tokenHash: null })
    .where(and(inArray(groupAsk.state, ['declined', 'taken_out']), ne(groupAsk.firstName, NAME_GONE), lt(groupAsk.decidedAt, before(asksKeptDays)))).returning({ id: groupAsk.id })
  await db.update(groupAsk).set({ phone: null }).where(and(eq(groupAsk.state, 'declined'), isNotNull(groupAsk.phone), lt(groupAsk.decidedAt, before(1))))
  await db.delete(groupAsk).where(and(eq(groupAsk.state, 'opened'), lt(groupAsk.decidedAt, before(1))))
  return names.length
}
