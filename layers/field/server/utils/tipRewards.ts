import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { partnerProfile, product, tip, tipReward, tipSpotter } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { hasStopped } from '~~/server/utils/messageLog'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { getCodeSettings } from '../../../booking/server/utils/codeSettings'
import { sendCard } from '../../../booking/server/utils/giftCards'
import { issueRewardCard, REFUND_ON_ITS_WAY, REFUND_STILL_OWED, TRIP_DONE, TRIP_KEPT } from '../../../booking/server/utils/referrals'
import { isHeld, shareTips, tipEarned, type TipEarns, type TipNews, type TipWait } from '../../shared/utils/tips'
import { inDaylight } from '../../../messaging/shared/utils/noticeTimes'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { whatsappSettings } from '~~/server/utils/whatsapp'
import { SCOUT_PAY_RULES } from '../../shared/utils/scoutPayRules'
import { TIP_RULES, type TipRules } from '../../shared/utils/tipRules'
import { tipEntries } from './atlas'
import { platformOrg } from './scoutAccess'
import { tellLate } from './tipLate'
import { givenIn, lockRewards, prospectsVerified, spotterCounts, tellSpotter, tipLimits } from './tips'

/**
 * What tips earn (#1110, D508): a one-way door (docs/code/35-one-way-doors.md).
 * A reward is only ever for a tip a sys-admin answered "new", once for each
 * thing that came of it (the table holds that), at the setting's amount of
 * the day. It is given whole or it waits: over R25's share, past the month's
 * most for everyone, or past the most one person may have. Trip credit is a
 * reward card; cash goes on the payout list (`tipPayouts.ts`), which only a
 * sys-admin pays, and only while Rewards in cash is on. Nothing here runs
 * while tips are off.
 */
const today = () => new Date().toISOString().slice(0, 10)
/** What each thing earns now. A partner who brings another earns the scout's fee, which is set with scouts' pay and nowhere else (#1373) */
async function amountsNow(rules: TipRules): Promise<Record<TipEarns, number>> {
  const { partnerPesewas } = await rulesNow(SCOUT_PAY_RULES)
  return { new: Number(rules.newPesewas), live: Number(rules.livePesewas), booked: Number(rules.bookedPesewas), partner: Number(partnerPesewas) }
}
/** News older than this isn't told: tips switched on again don't write about last month */
const NEWS_DAYS = 3

/** Products that a guest has been on, with the day over and the money still ours. A refund on its way waits (`settled`), unless what matters is only whether anything will be left */
async function bookedProducts(ids: string[], settled = true): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const rows = (await getAdminDB().execute(sql`
    select distinct l2.product_id as id from booking_line l2 join booking b on b.id = l2.booking_id
    where l2.product_id in (${sql.join(ids.map(id => sql`${id}::uuid`), sql`, `)}) and l2.status in ('held', 'quoted', 'accepted')
      and ${TRIP_DONE} and ${settled ? sql`not ${REFUND_ON_ITS_WAY} and not ${REFUND_STILL_OWED}` : sql`true`} and ${TRIP_KEPT} > 0`)).rows as Array<{ id: string }>
  return new Set(rows.map(r => r.id))
}

/** What is the spotter's own after all: a product they supply, or a business with their number on it, however it came to be there */
async function theirOwn(t: { partnerId: string | null, contact: string | null }, e: { productId: string | null, contactPhone: string | null }): Promise<boolean> {
  if (t.contact && e.contactPhone === t.contact) return true
  if (!e.productId) return false
  const [p] = await getAdminDB().select({ supplier: product.supplierOrganizationId, phone: partnerProfile.whatsappContact }).from(product).leftJoin(partnerProfile, eq(partnerProfile.organizationId, product.supplierOrganizationId)).where(eq(product.id, e.productId)).limit(1)
  return !!p && ((!!t.partnerId && p.supplier === t.partnerId) || (!!t.contact && p.phone === t.contact))
}

/**
 * Writes down what each tip answered "new" has earned since: its experience
 * on sale, its first trip done, its business through our call. Only for one
 * we first heard of from a tip, only its first tip, and once for each product
 * or prospect whatever is put together or kept apart in the atlas later.
 */
async function earn(orgId: string, amounts: Record<TipEarns, number>): Promise<number> {
  const db = getAdminDB()
  const tips = await db.select({ t: tip, contact: tipSpotter.contact }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId)).where(and(eq(tip.organizationId, orgId), eq(tip.verdict, 'new'))).orderBy(asc(tip.receivedAt), asc(tip.id))
  const entries = await tipEntries(orgId, tips.flatMap(x => x.t.atlasEntryId ? [x.t.atlasEntryId] : []))
  const groups = Map.groupBy(tips.filter(x => entries.has(x.t.atlasEntryId ?? '')), x => entries.get(x.t.atlasEntryId!)!.id)
  const had = Map.groupBy(await db.select({ tipId: tipReward.tipId, what: tipReward.what }).from(tipReward).where(eq(tipReward.organizationId, orgId)), r => r.tipId)
  const products = [...new Set([...entries.values()].flatMap(e => e.productId ? [e.productId] : []))]
  const made = new Map(products.length ? (await db.select({ id: product.id, at: product.createdAt }).from(product).where(inArray(product.id, products))).map(p => [p.id, p.at.getTime()]) : [])
  const [booked, verified] = [await bookedProducts(products), await prospectsVerified([...entries.values()].flatMap(e => e.prospects))]
  let n = 0
  for (const mine of groups.values()) {
    const { t, contact } = mine[0]!
    const e = entries.get(t.atlasEntryId!)!
    // We knew of it before the tip came, by an entry it was put with since; or it is on sale from before
    if (!contact || Date.parse(e.heardAt) < t.receivedAt.getTime()) continue
    const ours = !!e.productId && (made.get(e.productId) ?? 0) > t.receivedAt.getTime()
    const passed = e.prospects.find(p => verified.has(p))
    const already = new Set(mine.flatMap(x => had.get(x.t.id) ?? []).map(r => r.what))
    // The first one is earned by the answer itself (`answerFor()`); one set to nothing earns nothing
    const what = tipEarned(!!t.partnerId, { live: ours && e.live, booked: ours && booked.has(e.productId!), verified: !!passed }).filter(w => w !== 'new' && !already.has(w) && amounts[w] > 0)
    if (!what.length || await theirOwn({ partnerId: t.partnerId, contact }, e)) continue
    for (const w of what) {
      const amountPesewas = amounts[w]
      const about = w === 'partner' && passed ? passed : e.productId!
      n += await db.transaction(async (tx) => {
        // The answer may have been put right meanwhile, and a forgotten number has nobody to give it to
        const [still] = await tx.select({ id: tip.id }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId)).where(and(eq(tip.id, t.id), eq(tip.verdict, 'new'), isNull(tipSpotter.forgottenAt))).limit(1).for('update', { of: tip })
        if (!still) return 0
        // Once for the tip, and once for what it is about: either one there already stops it
        const [row] = await tx.insert(tipReward).values({ organizationId: orgId, tipId: t.id, spotterId: t.spotterId, what: w, about, amountPesewas }).onConflictDoNothing().returning({ id: tipReward.id })
        if (row) await trace({ action: 'tip.earned', level: 'platform', subject: { type: 'tip', id: t.id }, facts: { kind: w, amountPesewas } }, tx)
        return row ? 1 : 0
      })
    }
  }
  return n
}

/** A first booking's reward that still waits when all its money has gone back is taken off again: it is earned by a trip that was kept. One with a refund still on its way isn't given yet, and keeps its amount and its place: those are returned */
async function unearn(orgId: string): Promise<Set<string>> {
  const db = getAdminDB()
  const waiting = await db.select({ id: tipReward.id, about: tipReward.about }).from(tipReward).where(and(eq(tipReward.organizationId, orgId), eq(tipReward.state, 'waiting'), eq(tipReward.what, 'booked')))
  const abouts = [...new Set(waiting.flatMap(w => w.about ? [w.about] : []))]
  const [kept, settled] = [await bookedProducts(abouts, false), await bookedProducts(abouts)]
  const unsettled = new Set(waiting.filter(w => kept.has(w.about ?? '') && !settled.has(w.about ?? '')).map(w => w.id))
  const gone = waiting.filter(w => !kept.has(w.about ?? '')).map(w => w.id)
  if (!gone.length) return unsettled
  await db.transaction(async (tx) => {
    await lockRewards(tx, orgId)
    await tx.delete(tipReward).where(and(inArray(tipReward.id, gone), eq(tipReward.state, 'waiting')))
  })
  return unsettled
}

/** Gives what may be given now, oldest first. A card's code goes to the number the tip came from, after the transaction that made it */
async function give(orgId: string, rules: TipRules, unsettled: Set<string>): Promise<{ cards: number, cash: number, waiting: number }> {
  const [limits, codes] = [await tipLimits(), (await getCodeSettings()).settings]
  const cashOn = rules.cash === 'on'
  const { made, ...out } = await getAdminDB().transaction(async (tx) => {
    await lockRewards(tx, orgId)
    // Cash went off, or its payee did, before the list took it: it waits again, and is trip credit
    const back = await tx.execute(sql`update tip_reward r set state = 'waiting', given_on = null, updated_at = now() from tip_spotter s where s.id = r.spotter_id and s.forgotten_at is null and r.organization_id = ${orgId}::uuid and r.state = 'cash' and r.payout_id is null and (not ${cashOn} or s.payee_id is null) returning r.tip_id as tip, r.what, r.amount_pesewas as n`)
    for (const b of back.rows as Array<{ tip: string, what: string, n: number }>) await trace({ action: 'tip.reward_unlisted', level: 'platform', subject: { type: 'tip', id: b.tip }, facts: { kind: b.what, amountPesewas: b.n } }, tx)
    const waiting = (await tx.select({ r: tipReward, contact: tipSpotter.contact, payeeId: tipSpotter.payeeId, creditName: tipSpotter.creditName, name: tip.name, verdict: tip.verdict }).from(tipReward)
      .innerJoin(tipSpotter, eq(tipSpotter.id, tipReward.spotterId)).innerJoin(tip, eq(tip.id, tipReward.tipId))
      .where(and(eq(tipReward.organizationId, orgId), eq(tipReward.state, 'waiting'), eq(tip.verdict, 'new'), isNull(tipSpotter.forgottenAt))).orderBy(asc(tipReward.earnedAt), asc(tipReward.id)).for('update', { of: tipReward })).filter(w => !unsettled.has(w.r.id))
    const [counts, given] = [await spotterCounts(orgId, null, tx), await givenIn(orgId, today(), tx)]
    const held = (id: string) => { const c = counts.get(id) ?? { judged: 0, bad: 0 }; return isHeld(c.judged, c.bad, limits.maxPercent) }
    const may = shareTips(waiting.map(w => ({ id: w.r.id, spotterId: w.r.spotterId, amountPesewas: w.r.amountPesewas, held: held(w.r.spotterId) })), given, { month: Number(rules.monthPesewas), person: limits.personPesewas })
    const made: Array<{ id: string, contact: string | null }> = []
    let cash = 0
    for (const w of waiting) {
      const wait = may.get(w.r.id) as TipWait | null
      if (wait) {
        if (wait !== w.r.waits) await tx.update(tipReward).set({ waits: wait }).where(eq(tipReward.id, w.r.id))
        continue
      }
      const about = { level: 'platform' as const, subject: { type: 'tip', id: w.r.tipId } }
      if (cashOn && w.payeeId) {
        await tx.update(tipReward).set({ state: 'cash', waits: null, givenOn: today() }).where(eq(tipReward.id, w.r.id))
        await trace({ action: 'tip.reward_listed', ...about, facts: { kind: w.r.what, amountPesewas: w.r.amountPesewas, affiliate: w.payeeId } }, tx)
        cash++
        continue
      }
      // One with a number no text of ours reaches has the card's link in MY TIPS
      const sendTo = w.contact?.startsWith('+') ? w.contact : null
      const cardId = await issueRewardCard(tx, codes, { amountPesewas: w.r.amountPesewas, sendTo, recipientName: w.creditName, note: 'Thank you for telling us about a place.', referralCode: null, reason: 'tip reward' })
      await tx.update(tipReward).set({ state: 'card', waits: null, givenOn: today(), giftCardId: cardId }).where(eq(tipReward.id, w.r.id))
      await trace({ action: 'tip.reward_given', ...about, facts: { kind: w.r.what, amountPesewas: w.r.amountPesewas, method: 'gift_card' } }, tx)
      made.push({ id: cardId, contact: w.contact })
    }
    return { made, cards: made.length, cash, waiting: waiting.length - made.length - cash }
  })
  // After a STOP nothing is sent about a tip: the card's page is in MY TIPS
  for (const { id, contact } of made) if (contact && !await hasStopped(contact)) await sendCard(id).catch(e => console.error(`[tips] a reward's card wasn't sent: ${(e as Error).name}`))
  return out
}

/** The spotters' news: each answer and each thing earned, once (`message_log` holds that), for a few days in case a server stopped */
async function tellNews(orgId: string): Promise<number> {
  const db = getAdminDB()
  const since = sql`now() - make_interval(days => ${NEWS_DAYS})`
  const answered = await db.select({ id: tip.id, news: tip.verdict }).from(tip).where(and(eq(tip.organizationId, orgId), sql`${tip.judgedAt} > ${since}`)).limit(500)
  const earned = await db.select({ id: tipReward.tipId, news: tipReward.what }).from(tipReward).where(and(eq(tipReward.organizationId, orgId), inArray(tipReward.what, ['live', 'booked', 'partner']), sql`${tipReward.earnedAt} > ${since}`)).limit(500)
  let sent = 0
  for (const x of [...answered, ...earned]) if (['sent', 'unclear'].includes(await tellSpotter(x.id, x.news as TipNews))) sent++
  return sent
}

/** The hourly job, and after each answer: what came of the tips, what may be given, and who to tell. In the hours reminders go in, so nobody's phone rings at night for GH₵20. Safe to run twice */
export async function runTips(now = new Date()): Promise<string> {
  const rules = await rulesNow(TIP_RULES)
  if (rules.tips !== 'on') return 'tips are off'
  // With a stand-in Meta (tests, on localhost only) the day's hours are always open
  if (!inDaylight(now.getUTCHours() * 60 + now.getUTCMinutes(), await rulesNow(REMINDER_RULES)) && !whatsappSettings().standIn) return 'it waits for the day'
  const org = await platformOrg()
  const unsettled = await unearn(org.id)
  const earned = await earn(org.id, await amountsNow(rules))
  const g = await give(org.id, rules, unsettled)
  const told = await tellNews(org.id)
  const late = await tellLate(org.id, now)
  return `${earned} earned, ${g.cards} cards, ${g.cash} for the payout list, ${g.waiting} waiting, ${told} pieces of news are out, ${late} told that we are late`
}
