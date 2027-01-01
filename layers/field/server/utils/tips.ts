import { and, asc, count, desc, eq, gt, inArray, isNull, isNotNull, or, sql } from 'drizzle-orm'
import { affiliate, fieldVerify, giftCard, organization, partnerProfile, tip, tipReward, tipSpotter } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { hasStopped, sendToPhone } from '~~/server/utils/messageLog'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { giftCardToken } from '../../../booking/server/utils/giftCards'
import { notAScout } from '../../../booking/server/utils/referrals'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { template } from '../../../messaging/shared/utils/templates'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { brandLead, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { badShareBp, heardWords, isBad, isHeld, newsWords, tipDays, tipStands, type TipEarns, type TipNews, type TipVerdict, type TipWait } from '../../shared/utils/tips'
import { TIP_RULES } from '../../shared/utils/tipRules'
import { atlasCategories, atlasNames, atlasRefusal, atlasSettings, dropTipEntry, forgetTipPhones, likeTip, mergeEntries, nameTipEntry, provenTip, reportsOf, separate, tipEntries, tipEntriesWith } from './atlas'
import { queueCopies } from './photoCopies'
import type { FieldTx } from './prospects'
import { platformOrg } from './scoutAccess'
import { enterTip } from './tipInbound'

/**
 * Answering spotters' tips (#1110, D507 to D509): System → Tips. Sys-admins
 * only: every route asks first. A business's phone leaves by `tipContact()`
 * alone, written down first (D455); a spotter's number leaves by nothing.
 * What an answer earns is worked out in `tipRewards.ts`.
 */
type Row = typeof tip.$inferSelect
type Db = Pick<FieldTx, 'select'>
const refuse = atlasRefusal
const today = () => new Date().toISOString().slice(0, 10)
/** Answers the page shows once they are given */
const DONE_SHOWN = 30

/** Each spotter's answered tips, and the bad ones among them (R25), up to the end of a day */
export async function spotterCounts(orgId: string, day: string | null = null, db: Db = getAdminDB()) {
  const rows = await db.select({ id: tip.spotterId, judged: count(), bad: sql<number>`count(*) filter (where ${tip.verdict} in ('duplicate', 'wrong', 'own'))::int` }).from(tip)
    .where(and(eq(tip.organizationId, orgId), isNotNull(tip.verdict), day ? sql`(${tip.judgedAt} at time zone 'UTC')::date <= ${day}::date` : undefined)).groupBy(tip.spotterId)
  return new Map(rows.map(r => [r.id, { judged: r.judged, bad: r.bad }]))
}
/** What each spotter was given in a month so far, and all of them together: by the day it was given */
export async function givenIn(orgId: string, day: string, db: Db = getAdminDB()) {
  const rows = await db.select({ id: tipReward.spotterId, n: sql<number>`sum(${tipReward.amountPesewas})::int` }).from(tipReward)
    .where(and(eq(tipReward.organizationId, orgId), sql`${tipReward.givenOn} between date_trunc('month', ${day}::date)::date and ${day}::date`)).groupBy(tipReward.spotterId)
  return { by: new Map(rows.map(r => [r.id, r.n])), all: rows.reduce((n, r) => n + r.n, 0) }
}
/** How somebody is named on our pages: what they asked us to say, else the end of their number. Never the number */
export const spotterName = (s: { contact: string | null, creditName: string | null }) => s.creditName ?? (s.contact?.startsWith('+') ? `Spotter ••${s.contact.slice(-3)}` : s.contact ? 'Spotter with a hidden number' : 'Forgotten spotter')

/**
 * Who the guide says found an experience (#1128, D507), by every report of it:
 * the first tip we answered as new, and only by the name its spotter gave us
 * to use. Null for one who gave none or has been forgotten.
 */
export async function foundBy(orgId: string, entryIds: string[]): Promise<string | null> {
  const [first] = await getAdminDB().select({ name: tipSpotter.creditName }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId))
    .where(and(eq(tip.organizationId, orgId), inArray(tip.atlasEntryId, entryIds), eq(tip.verdict, 'new'))).orderBy(asc(tip.receivedAt)).limit(1)
  return first?.name ?? null
}

/* ---- what the spotter reads ---- */

/** Somebody's own tips, newest first, for MY TIPS; null when they never sent one */
export async function tipsOfSpotter(hash: string) {
  const db = getAdminDB()
  const [s] = await db.select().from(tipSpotter).where(eq(tipSpotter.contactHash, hash)).limit(1)
  if (!s) return null
  const mine = await db.select().from(tip).where(eq(tip.spotterId, s.id)).orderBy(desc(tip.receivedAt)).limit(50)
  const rewards = mine.length ? await db.select().from(tipReward).where(inArray(tipReward.tipId, mine.map(t => t.id))) : []
  const entries = await tipEntries(s.organizationId, mine.flatMap(t => t.atlasEntryId ? [t.atlasEntryId] : []))
  const base = receiptSettings().base
  const cards = await db.select({ id: giftCard.id, left: giftCard.balancePesewas }).from(giftCard).innerJoin(tipReward, eq(tipReward.giftCardId, giftCard.id))
    .where(and(eq(tipReward.spotterId, s.id), eq(giftCard.status, 'active'), gt(giftCard.balancePesewas, 0), sql`${giftCard.validUntil} >= current_date`)).orderBy(asc(giftCard.validUntil)).limit(5)
  return {
    creditName: s.creditName,
    tips: mine.map((t) => {
      const earned = rewards.filter(r => r.tipId === t.id)
      return { name: t.name, stands: tipStands({ verdict: t.verdict as TipVerdict | null, stage: entries.get(t.atlasEntryId ?? '')?.stage ?? null }), earned: earned.reduce((n, r) => n + r.amountPesewas, 0), waits: earned.find(r => r.state === 'waiting' && r.waits)?.waits as TipWait | undefined ?? null }
    }),
    cards: cards.map(c => ({ link: `${base}/gift/${giftCardToken(c.id)}`, leftPesewas: c.left }))
  }
}

/**
 * Tells the spotter what became of a tip, once for each thing: WhatsApp's
 * template, else a text. Only the number the tip came from, never one a
 * request names, and nothing after a STOP: none of this is about a booking.
 */
export async function tellSpotter(tipId: string, news: TipNews): Promise<string> {
  if ((await rulesNow(TIP_RULES)).tips !== 'on') return 'off'
  const db = getAdminDB()
  const [t] = await db.select({ name: tip.name, verdict: tip.verdict, contact: tipSpotter.contact }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId)).where(eq(tip.id, tipId)).limit(1)
  // An answer put right since is told as it is now, by whoever changed it
  if (!t?.contact || (!['live', 'booked', 'partner'].includes(news) && t.verdict !== news)) return 'nothing to say'
  if (await hasStopped(t.contact)) return 'stopped'
  const [r] = await db.select({ n: tipReward.amountPesewas }).from(tipReward).where(and(eq(tipReward.tipId, tipId), eq(tipReward.what, news))).limit(1)
  const words = newsWords(news, r?.n ?? null)
  const s = await sendToPhone({ bookingId: null, code: '', audience: null, kind: 'tip_news', subject: `${tipId}:${news}` }, t.contact, template('tip_news', [t.name, words]), `${brandLead(siteBrand())}: your tip, ${t.name}: ${words} Reply MY TIPS on WhatsApp to see them all.`)
  return s.outcome
}

/* ---- System → Tips ---- */

interface Seen { t: Row, contact: string | null, creditName: string | null, partner: string | null }
const line = (x: Seen, limit: number | null, entry: { id: string, stage: string } | undefined) => {
  const waited = x.t.verdict ? null : tipDays(x.t.receivedAt.toISOString(), today())
  return {
    id: x.t.id, name: x.t.name, category: x.t.category, on: x.t.receivedAt.toISOString().slice(0, 10), waited, late: waited != null && limit != null && waited > limit, spotterId: x.t.spotterId, spotter: spotterName(x), partner: x.partner,
    hasPin: x.t.lat != null, hasPhoto: !!x.t.photoId, hasPhone: !!x.t.contactPhone, verdict: x.t.verdict as TipVerdict | null, answeredOn: x.t.judgedAt?.toISOString().slice(0, 10) ?? null, entryId: entry?.id ?? null, stage: entry?.stage ?? null
  }
}
const seen = () => getAdminDB().select({ t: tip, contact: tipSpotter.contact, creditName: tipSpotter.creditName, partner: organization.name }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId)).leftJoin(organization, eq(organization.id, tip.partnerId)).$dynamic()
const r24 = async () => { const { days } = await ruleLimits('R24'); return days == null ? null : Number(days) }
const r25 = async () => { const { maxPercent, rewardCapCedis } = await ruleLimits('R25'); return { maxPercent: Number(maxPercent ?? 100), personPesewas: rewardCapCedis == null ? null : Number(rewardCapCedis) * 100 } }
export { r25 as tipLimits }

export async function tipsOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const [rules, limit, limits, counts, given] = [await rulesNow(TIP_RULES), await r24(), await r25(), await spotterCounts(org.id), await givenIn(org.id, today())]
  const [open, done] = [
    await seen().where(and(eq(tip.organizationId, org.id), isNull(tip.verdict))).orderBy(asc(tip.receivedAt)),
    await seen().where(and(eq(tip.organizationId, org.id), isNotNull(tip.verdict))).orderBy(desc(tip.judgedAt)).limit(DONE_SHOWN)
  ]
  const entries = await tipEntries(org.id, [...open, ...done].flatMap(x => x.t.atlasEntryId ? [x.t.atlasEntryId] : []))
  const lines = (list: Seen[]) => list.map(x => line(x, limit, entries.get(x.t.atlasEntryId ?? '')))
  const people = await db.select({ s: tipSpotter, tips: sql<number>`(select count(*)::int from tip x where x.spotter_id = ${tipSpotter.id})`, waiting: sql<number>`(select coalesce(sum(amount_pesewas), 0)::int from tip_reward r where r.spotter_id = ${tipSpotter.id} and r.state = 'waiting')`, waits: sql<string | null>`(select max(waits) from tip_reward r where r.spotter_id = ${tipSpotter.id} and r.state = 'waiting')`, payee: affiliate.name })
    .from(tipSpotter).leftJoin(affiliate, eq(affiliate.id, tipSpotter.payeeId)).where(eq(tipSpotter.organizationId, org.id)).orderBy(desc(tipSpotter.updatedAt)).limit(200)
  // Who cash could go to: people and businesses in System → Gift cards and codes → Affiliates, where their tax number and account are kept
  const payees = rules.cash === 'on' ? await db.select({ id: affiliate.id, name: affiliate.name }).from(affiliate).where(canBePaid()).orderBy(asc(affiliate.name)) : []
  return {
    on: rules.tips === 'on', cash: rules.cash === 'on', limitDays: limit, maxPercent: limits.maxPercent, personPesewas: limits.personPesewas, monthPesewas: Number(rules.monthPesewas), givenPesewas: given.all,
    waiting: lines(open), done: lines(done), categories: await atlasCategories(db), payees,
    spotters: people.map(({ s, tips, waiting, waits, payee }) => {
      const c = counts.get(s.id) ?? { judged: 0, bad: 0 }
      return { id: s.id, name: spotterName(s), tips, ...c, shareBp: badShareBp(c.judged, c.bad), held: isHeld(c.judged, c.bad, limits.maxPercent), givenPesewas: given.by.get(s.id) ?? 0, waitingPesewas: waiting, waits: waits as TipWait | null, payeeId: s.payeeId, payee, forgotten: !!s.forgottenAt }
    })
  }
}
export type TipsOffice = Awaited<ReturnType<typeof tipsOffice>>

const oneTip = async (orgId: string, id: string, db: Db = getAdminDB()) => {
  const [t] = await db.select().from(tip).where(and(eq(tip.id, id), eq(tip.organizationId, orgId))).limit(1)
  if (!t) throw refuse(404, 'No such tip')
  return t
}
/** Whether a tip looks like its spotter's own business: their own number on it, or the number of a business they are */
async function looksOwn(t: Pick<Row, 'contactPhone' | 'partnerId'>, spotter: string | null, db: Db = getAdminDB()): Promise<boolean> {
  if (!t.contactPhone) return false
  if (t.contactPhone === spotter) return true
  if (!t.partnerId) return false
  return (await db.select({ id: partnerProfile.organizationId }).from(partnerProfile).where(and(eq(partnerProfile.organizationId, t.partnerId), eq(partnerProfile.whatsappContact, t.contactPhone))).limit(1)).length > 0
}

export async function tipPage(id: string) {
  const org = await platformOrg()
  const db = getAdminDB()
  const [x] = await seen().where(and(eq(tip.id, id), eq(tip.organizationId, org.id))).limit(1)
  if (!x) throw refuse(404, 'No such tip')
  const pin = x.t.lat == null ? null : { lat: x.t.lat, lng: x.t.lng! }
  const [entries, rewards, limit, limits, counts, categories] = [await tipEntries(org.id, x.t.atlasEntryId ? [x.t.atlasEntryId] : []), await db.select().from(tipReward).where(eq(tipReward.tipId, id)).orderBy(asc(tipReward.earnedAt)), await r24(), await r25(), await spotterCounts(org.id), await atlasCategories(db)]
  const c = counts.get(x.t.spotterId) ?? { judged: 0, bad: 0 }
  return {
    ...line(x, limit, entries.get(x.t.atlasEntryId ?? '')), pin, limitDays: limit, categories, toldOn: x.t.toldOn, heard: heardWords(siteBrand().name, !!x.t.photoId),
    /** Their own number, or their own business's */
    own: x.t.ownNumber || await looksOwn(x.t, x.contact),
    spotterTips: { ...c, held: isHeld(c.judged, c.bad, limits.maxPercent) },
    like: x.t.verdict ? [] : await likeTip(org.id, x.t.atlasEntryId, { name: x.t.name, category: x.t.category, pin, contactPhone: x.t.contactPhone }),
    entries: x.t.verdict && !canChange(rewards) ? [] : (await atlasNames(org.id)).filter(e => e.id !== x.t.atlasEntryId),
    canAnswer: canChange(rewards),
    rewards: rewards.map(r => ({ what: r.what as TipEarns, amountPesewas: r.amountPesewas, state: r.state as 'waiting' | 'card' | 'cash' | 'lapsed', waits: r.waits as TipWait | null, on: r.givenOn, onList: !!r.payoutId }))
  }
}
export type TipPage = Awaited<ReturnType<typeof tipPage>>

/** The business's phone, to a named person, once it is written down that they looked, with what to say first */
export async function tipContact(by: string, id: string) {
  const t = await oneTip((await platformOrg()).id, id)
  if (!await trace({ action: 'tip.contact_opened', level: 'platform', userId: by, subject: { type: 'tip', id } })) throw refuse(503, 'That couldn\'t be written down, so it isn\'t shown. Try again.')
  return { contactName: null, contactPhone: t.contactPhone }
}
/** Its photo, for the page that has checked who asks */
export async function tipPhoto(id: string) {
  const t = await oneTip((await platformOrg()).id, id)
  if (!t.photoId) throw refuse(404, 'No photo')
  return { organizationId: t.organizationId, prospectId: t.id, id: t.photoId }
}

/** Giving, and changing an answer something may be given for, are one at a time: two runs never both fit under one cap, and an answer never changes under a reward on its way. After a tip's row, before any reward's */
export const lockRewards = (tx: FieldTx, orgId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tip-rewards:${orgId}`}))`)
/** Once anything was given, the answer it was given for stands */
const canChange = (rewards: Array<{ state: string }>) => !rewards.some(r => r.state === 'card' || r.state === 'cash')

export interface TipAnswer { verdict: TipVerdict, /** What it is, when the spotter didn't say */ category?: string | null, /** For one we knew: which */ into?: string | null, /** We rang or went there, and told them how we heard of them */ spoke?: boolean, /** Its name, with anything else they wrote cut off (D507) */ name?: string }

/**
 * Our answer to a tip: it goes with the atlas or leaves it, the first reward
 * is earned, and the spotter hears. It can be put right until something was
 * given for it. The two steps in the atlas that are transactions of their own
 * (put together, kept apart) come first, and can be done twice.
 */
export async function answerFor(by: string, id: string, a: TipAnswer) {
  const org = await platformOrg()
  const [rules, settings] = [await rulesNow(TIP_RULES), await atlasSettings()]
  const before = await oneTip(org.id, id)
  if (a.verdict === before.verdict) throw refuse(409, 'That is the answer already. Reload the page.', { reason: 'moved' })
  const stillOpen = async (db: Db) => { if (!canChange(await db.select({ state: tipReward.state }).from(tipReward).where(eq(tipReward.tipId, id)))) throw refuse(409, 'Something was given for this answer, so it stands.', { reason: 'given' }) }
  await stillOpen(getAdminDB())
  if (a.verdict === 'duplicate') {
    if (!a.into || a.into === before.atlasEntryId) throw refuse(422, 'Choose which one it is.')
    if (!(await atlasNames(org.id)).some(e => e.id === a.into)) throw refuse(422, 'Choose which one it is.')
  }
  const kind = before.category ?? a.category ?? null
  // Only one that stays in the atlas by itself needs a kind
  if (!kind && (a.verdict === 'new' || a.verdict === 'own')) throw refuse(422, 'Choose what it is.')
  // Put with another entry by the answer before this one: apart again first
  if (before.verdict === 'duplicate' && before.atlasEntryId) {
    const root = (await reportsOf(org.id, before.atlasEntryId))[0]
    if (root && root !== before.atlasEntryId) await separate(by, before.atlasEntryId, root)
  }
  if (a.verdict === 'duplicate' && before.atlasEntryId) await mergeEntries(by, before.atlasEntryId, a.into!)
  const kept = await getAdminDB().transaction(async (tx) => {
    const [t] = await tx.select().from(tip).where(eq(tip.id, id)).for('update').limit(1)
    if (!t || t.verdict !== before.verdict || t.updatedAt.getTime() !== before.updatedAt.getTime()) throw refuse(409, 'It changed since you opened it. Reload the page.', { reason: 'moved' })
    await lockRewards(tx, org.id)
    await stillOpen(tx)
    const [s] = await tx.select({ contact: tipSpotter.contact, forgottenAt: tipSpotter.forgottenAt }).from(tipSpotter).where(eq(tipSpotter.id, t.spotterId)).limit(1)
    // Looked at while the phone is still here: a second answer has none to look at
    const ownNumber = t.ownNumber || await looksOwn(t, s?.contact ?? null, tx)
    if (a.verdict === 'new' && ownNumber) throw refuse(422, 'The number on it is their own, so it is their own business.', { reason: 'own' })
    const stays = a.verdict === 'new' || a.verdict === 'own'
    const name = a.name ?? t.name
    const atlasEntryId = stays ? await enterTip(tx, { ...t, name, category: t.category ?? kind }) : t.atlasEntryId
    if (stays && t.atlasEntryId) await nameTipEntry(tx, org.id, t.atlasEntryId, t.name, name)
    if (stays && atlasEntryId) await provenTip(tx, org.id, atlasEntryId, by, { pin: t.lat == null ? null : { lat: t.lat, lng: t.lng! }, contactPhone: t.contactPhone, spoke: !!a.spoke }, settings)
    // The business's phone leaves the tip whatever the answer: on the entry when it is there, nowhere when it isn't
    await tx.update(tip).set({ name, ownNumber, category: t.category ?? kind, verdict: a.verdict, judgedAt: new Date(), judgedBy: by, asking: null, contactPhone: null, atlasEntryId, ...(a.spoke && !t.toldOn ? { toldOn: today(), toldBy: by } : {}) }).where(eq(tip.id, id))
    const dropped = a.verdict === 'wrong' && !!t.atlasEntryId && await dropTipEntry(tx, org.id, t.atlasEntryId, by)
    if (!stays && t.atlasEntryId && !dropped) await nameTipEntry(tx, org.id, t.atlasEntryId, t.name, name)
    // What an earlier answer earned and nobody had been given yet goes with it
    await tx.delete(tipReward).where(and(eq(tipReward.tipId, id), eq(tipReward.state, 'waiting')))
    // A partner earns the scout's fee instead, later; somebody who asked to be forgotten earns nothing more
    if (a.verdict === 'new' && !t.partnerId && !s?.forgottenAt && Number(rules.newPesewas) > 0) await tx.insert(tipReward).values({ organizationId: org.id, tipId: id, spotterId: t.spotterId, what: 'new', amountPesewas: Number(rules.newPesewas) }).onConflictDoNothing({ target: [tipReward.tipId, tipReward.what] })
    await trace({ action: 'tip.answered', level: 'platform', userId: by, subject: { type: 'tip', id }, facts: { result: a.verdict, days: tipDays(t.receivedAt.toISOString(), today()), ...(before.verdict ? { was: before.verdict } : {}) } }, tx)
    if (a.spoke && !t.toldOn) await trace({ action: 'tip.business_told', level: 'platform', userId: by, subject: { type: 'tip', id } }, tx)
    // Somebody has put more on its entry since, so it stays there for them to settle
    return a.verdict === 'wrong' && !!t.atlasEntryId && !dropped
  })
  return { verdict: a.verdict, bad: isBad(a.verdict), entryKept: kept }
}

/** We told the business how we heard of it, on another day than the answer */
export async function toldThem(by: string, id: string) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [t] = await tx.update(tip).set({ toldOn: today(), toldBy: by }).where(and(eq(tip.id, id), eq(tip.organizationId, org.id), isNull(tip.toldOn))).returning({ id: tip.id })
    if (t) await trace({ action: 'tip.business_told', level: 'platform', userId: by, subject: { type: 'tip', id } }, tx)
    else await oneTip(org.id, id, tx)
    return { ok: true }
  })
}

/** The tip behind an atlas entry or a scout's prospect whose business hasn't been told how we heard of it: what to say first, whoever rings or goes (D507). Null when there is none, or they know */
export async function heardBy(id: string): Promise<{ tipId: string, say: string } | null> {
  const org = await platformOrg()
  const reports = await reportsOf(org.id, id)
  if (!reports.length) return null
  const [t] = await getAdminDB().select({ id: tip.id, photoId: tip.photoId }).from(tip).where(and(inArray(tip.atlasEntryId, reports), inArray(tip.verdict, ['new', 'own']), isNull(tip.toldOn))).orderBy(asc(tip.receivedAt)).limit(1)
  return t ? { tipId: t.id, say: heardWords(siteBrand().name, !!t.photoId) } : null
}

/** The same for every experience at once, by its first entry, for the download */
export async function heardOfAll(): Promise<Map<string, string>> {
  const org = await platformOrg()
  const tips = await getAdminDB().select({ entry: tip.atlasEntryId, photoId: tip.photoId }).from(tip).where(and(eq(tip.organizationId, org.id), inArray(tip.verdict, ['new', 'own']), isNull(tip.toldOn), isNotNull(tip.atlasEntryId)))
  const entries = await tipEntries(org.id, tips.map(t => t.entry!))
  return new Map(tips.flatMap(t => entries.has(t.entry!) ? [[entries.get(t.entry!)!.id, heardWords(siteBrand().name, !!t.photoId)] as const] : []))
}

/** Who a spotter's cash can go to: the affiliates a person added. Never a tour organiser's row, nor a scout's (#1407), whose payouts add up what those earn and would leave the tips out */
const canBePaid = () => and(isNull(affiliate.organiserId), notAScout)

/** Paid in cash, as this payee, or in trip credit (null). Cash has to be on (D508) */
export async function payAs(by: string, spotterId: string, payeeId: string | null) {
  const org = await platformOrg()
  if (payeeId && (await rulesNow(TIP_RULES)).cash !== 'on') throw refuse(409, 'Rewards in cash are off. They stay off until the accountant has said how they are taxed.')
  return await getAdminDB().transaction(async (tx) => {
    if (payeeId && !(await tx.select({ id: affiliate.id }).from(affiliate).where(and(eq(affiliate.id, payeeId), canBePaid())).limit(1)).length) throw refuse(422, 'Choose who is paid.')
    const [s] = await tx.update(tipSpotter).set({ payeeId }).where(and(eq(tipSpotter.id, spotterId), eq(tipSpotter.organizationId, org.id), isNull(tipSpotter.forgottenAt))).returning({ id: tipSpotter.id })
    if (!s) throw refuse(404, 'No such spotter')
    await trace({ action: 'tip.payee_set', level: 'platform', userId: by, subject: { type: 'tip_spotter', id: spotterId }, facts: { affiliate: payeeId, method: payeeId ? 'manual' : 'gift_card' } }, tx)
    return { ok: true }
  })
}

/** Which scouts' prospects passed our call, and so earned a scout's fee (D456) */
export async function prospectsVerified(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  return new Set((await getAdminDB().select({ id: fieldVerify.prospectId }).from(fieldVerify).where(and(inArray(fieldVerify.prospectId, ids), isNotNull(fieldVerify.feeEarnedAt)))).map(r => r.id))
}

/* ---- keeping and forgetting ---- */

/** Everything we hold for a number as a spotter, for their copy, and any tip about a business with it */
export async function tipsHeld(phone: string) {
  const db = getAdminDB()
  const [s] = await db.select().from(tipSpotter).where(eq(tipSpotter.contact, phone)).limit(1)
  const mine = s ? await db.select().from(tip).where(eq(tip.spotterId, s.id)).orderBy(asc(tip.receivedAt)) : []
  const rewards = s ? await db.select().from(tipReward).where(eq(tipReward.spotterId, s.id)) : []
  const about = [...await db.select({ name: tip.name, on: tip.receivedAt }).from(tip).where(eq(tip.contactPhone, phone)), ...await tipEntriesWith((await platformOrg()).id, phone)]
  if (!s && !about.length) return null
  return {
    foundBy: s?.creditName ?? null,
    tips: mine.map(t => ({ name: t.name, sentOn: t.receivedAt, pin: t.lat == null ? null : { lat: t.lat, lng: t.lng }, businessPhone: t.contactPhone, photo: !!t.photoId, answer: t.verdict, earned: rewards.filter(r => r.tipId === t.id).map(r => ({ what: r.what, amountPesewas: r.amountPesewas, state: r.state, givenOn: r.givenOn })) })),
    aboutABusinessWithThisNumber: about.map(t => ({ name: t.name, heardOn: t.on, from: 'Somebody who told us about it' }))
  }
}

/** A number is forgotten: the spotter keeps no number, name or payee, what they hadn't been given lapses, and a tip about a business with it loses the phone, as does its entry in the atlas. The tips themselves stay, saying nothing of who sent them */
export async function forgetSpotters(where: { phones: string[] } | { ids: string[] }, by: string | null, why: 'request' | 'retention'): Promise<number> {
  const list = 'phones' in where ? where.phones : where.ids
  if (!list.length) return 0
  return await getAdminDB().transaction(async (tx) => {
    const org = await platformOrg()
    const theirs = and('phones' in where ? inArray(tipSpotter.contact, list) : inArray(tipSpotter.id, list), isNull(tipSpotter.forgottenAt))
    // In the order every other path takes them: tips, the rewards' lock, then the spotter
    await tx.select({ id: tip.id }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId)).where('phones' in where ? or(theirs, inArray(tip.contactPhone, list)) : theirs).orderBy(tip.id).for('update', { of: tip })
    await lockRewards(tx, org.id)
    const rows = await tx.select({ id: tipSpotter.id }).from(tipSpotter).where(theirs).orderBy(tipSpotter.id).for('update')
    if ('phones' in where) {
      await tx.update(tip).set({ contactPhone: null }).where(inArray(tip.contactPhone, list))
      await forgetTipPhones(tx, org.id, list, by)
    }
    for (const { id } of rows) {
      // What no list has taken yet, in credit or in cash: there is nobody to give it to
      await tx.update(tipReward).set({ state: 'lapsed', waits: null, givenOn: null }).where(and(eq(tipReward.spotterId, id), or(eq(tipReward.state, 'waiting'), and(eq(tipReward.state, 'cash'), isNull(tipReward.payoutId)))))
      await tx.update(tip).set({ asking: null }).where(eq(tip.spotterId, id))
      await tx.update(tipSpotter).set({ contact: null, contactHash: null, creditName: null, payeeId: null, forgottenAt: new Date() }).where(eq(tipSpotter.id, id))
      await trace({ action: 'tip.spotter_forgotten', level: 'platform', userId: by ?? undefined, subject: { type: 'tip_spotter', id }, facts: { reason: why } }, tx)
    }
    return rows.length
  })
}

/** The night's clear-out: photos some days after their answer, and spotters nobody has heard from in months. A reward still waiting then lapses, or one held for ever would keep a number for ever; cash already on a payout is paid first */
export async function clearOldTips(now = new Date()) {
  const rules = await rulesNow(TIP_RULES)
  const db = getAdminDB()
  const photos = await db.transaction(async (tx) => {
    const old = await tx.select({ id: tip.id, org: tip.organizationId, photo: tip.photoId }).from(tip).where(and(isNotNull(tip.photoId), sql`${tip.judgedAt} < ${now.toISOString()}::timestamptz - make_interval(days => ${Number(rules.photoDays)})`)).orderBy(tip.id).limit(500).for('update')
    for (const t of old) {
      await tx.update(tip).set({ photoId: null }).where(eq(tip.id, t.id))
      await queueCopies({ organizationId: t.org, prospectId: t.id, ids: [t.photo!] }, tx)
    }
    return old.length
  })
  const quiet = await db.select({ id: tipSpotter.id }).from(tipSpotter).where(and(isNull(tipSpotter.forgottenAt),
    sql`greatest(${tipSpotter.createdAt}, (select max(t.received_at) from tip t where t.spotter_id = tip_spotter.id), (select max(coalesce(r.given_on::timestamptz, r.earned_at)) from tip_reward r where r.spotter_id = tip_spotter.id)) < ${now.toISOString()}::timestamptz - make_interval(months => ${Number(rules.keepMonths)})`,
    sql`not exists (select 1 from tip_reward r join payout p on p.id = r.payout_id where r.spotter_id = tip_spotter.id and p.status <> 'paid')`)).limit(500)
  return { photos, spotters: await forgetSpotters({ ids: quiet.map(s => s.id) }, null, 'retention') }
}
