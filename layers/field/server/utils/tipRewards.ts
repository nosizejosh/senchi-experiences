import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { tip, tipReward, tipSpotter } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { getCodeSettings } from '../../../booking/server/utils/codeSettings'
import { sendCard } from '../../../booking/server/utils/giftCards'
import { issueRewardCard, REFUND_ON_ITS_WAY, REFUND_STILL_OWED, TRIP_DONE, TRIP_KEPT } from '../../../booking/server/utils/referrals'
import { isHeld, shareTips, tipEarned, type TipEarns, type TipNews, type TipWait } from '../../shared/utils/tips'
import { inDaylight } from '../../../messaging/shared/utils/noticeTimes'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { whatsappSettings } from '~~/server/utils/whatsapp'
import { TIP_RULES, type TipRules } from '../../shared/utils/tipRules'
import { tipEntries } from './atlas'
import { platformOrg } from './scoutAccess'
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
const AMOUNT: Record<TipEarns, keyof TipRules> = { new: 'newPesewas', live: 'livePesewas', booked: 'bookedPesewas', partner: 'partnerPesewas' }
/** News older than this isn't told: tips switched on again don't write about last month */
const NEWS_DAYS = 3

/** Products made since `after` that a guest has been on, with the day over and the money still ours */
async function bookedProducts(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const rows = (await getAdminDB().execute(sql`
    select distinct l2.product_id as id from booking_line l2 join booking b on b.id = l2.booking_id
    where l2.product_id in (${sql.join(ids.map(id => sql`${id}::uuid`), sql`, `)}) and l2.status in ('held', 'quoted', 'accepted')
      and ${TRIP_DONE} and not ${REFUND_ON_ITS_WAY} and not ${REFUND_STILL_OWED} and ${TRIP_KEPT} > 0`)).rows as Array<{ id: string }>
  return new Set(rows.map(r => r.id))
}

/** Writes down what each tip answered "new" has earned since: its experience on sale, its first trip done, its business through our call */
async function earn(orgId: string, rules: TipRules): Promise<number> {
  const db = getAdminDB()
  // The first tip about an experience earns; two that turned out to be one are one
  const tips = await db.select().from(tip).where(and(eq(tip.organizationId, orgId), eq(tip.verdict, 'new'))).orderBy(asc(tip.receivedAt), asc(tip.id))
  const entries = await tipEntries(orgId, tips.flatMap(t => t.atlasEntryId ? [t.atlasEntryId] : []))
  const first = new Map<string, typeof tips[number]>()
  for (const t of tips) { const e = entries.get(t.atlasEntryId ?? ''); if (e && !first.has(e.id)) first.set(e.id, t) }
  const products = [...new Set([...entries.values()].flatMap(e => e.productId ? [e.productId] : []))]
  const made = new Map(products.length ? ((await db.execute(sql`select id, created_at from product where id in (${sql.join(products.map(id => sql`${id}::uuid`), sql`, `)})`)).rows as Array<{ id: string, created_at: string | Date }>).map(p => [p.id, new Date(p.created_at)]) : [])
  const [booked, verified] = [await bookedProducts(products), await prospectsVerified([...entries.values()].flatMap(e => e.prospects))]
  let n = 0
  for (const [entryId, t] of first) {
    const e = [...entries.values()].find(x => x.id === entryId)!
    // On sale before the tip came: nothing of it came from the tip
    const ours = !!e.productId && (made.get(e.productId)?.getTime() ?? 0) > t.receivedAt.getTime()
    const what = tipEarned(!!t.partnerId, { live: ours && e.live, booked: ours && booked.has(e.productId!), verified: e.prospects.some(p => verified.has(p)) })
    for (const w of what) {
      const amountPesewas = Number(rules[AMOUNT[w]])
      // The first one is earned by the answer itself (`answerFor()`); one set to nothing earns nothing
      if (w === 'new' || amountPesewas <= 0) continue
      n += await db.transaction(async (tx) => {
        // The answer may have been put right meanwhile, and a forgotten number has nobody to give it to
        const [still] = await tx.select({ id: tip.id }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId)).where(and(eq(tip.id, t.id), eq(tip.verdict, 'new'), isNull(tipSpotter.forgottenAt))).limit(1).for('update', { of: tip })
        if (!still) return 0
        const [row] = await tx.insert(tipReward).values({ organizationId: orgId, tipId: t.id, spotterId: t.spotterId, what: w, amountPesewas }).onConflictDoNothing({ target: [tipReward.tipId, tipReward.what] }).returning({ id: tipReward.id })
        if (row) await trace({ action: 'tip.earned', level: 'platform', subject: { type: 'tip', id: t.id }, facts: { kind: w, amountPesewas } }, tx)
        return row ? 1 : 0
      })
    }
  }
  return n
}

/** Gives what may be given now, oldest first. A card's code goes to the number the tip came from, after the transaction that made it */
async function give(orgId: string, rules: TipRules): Promise<{ cards: number, cash: number, waiting: number }> {
  const [limits, codes] = [await tipLimits(), (await getCodeSettings()).settings]
  const cashOn = rules.cash === 'on'
  const { made, ...out } = await getAdminDB().transaction(async (tx) => {
    await lockRewards(tx, orgId)
    // Cash went off, or its payee did, before the list took it: it waits again, and is trip credit
    await tx.execute(sql`update tip_reward r set state = 'waiting', given_on = null, updated_at = now() from tip_spotter s where s.id = r.spotter_id and r.organization_id = ${orgId}::uuid and r.state = 'cash' and r.payout_id is null and (not ${cashOn} or s.payee_id is null)`)
    const waiting = await tx.select({ r: tipReward, contact: tipSpotter.contact, payeeId: tipSpotter.payeeId, creditName: tipSpotter.creditName, name: tip.name, verdict: tip.verdict }).from(tipReward)
      .innerJoin(tipSpotter, eq(tipSpotter.id, tipReward.spotterId)).innerJoin(tip, eq(tip.id, tipReward.tipId))
      .where(and(eq(tipReward.organizationId, orgId), eq(tipReward.state, 'waiting'), eq(tip.verdict, 'new'))).orderBy(asc(tipReward.earnedAt), asc(tipReward.id)).for('update', { of: tipReward })
    const [counts, given] = [await spotterCounts(orgId, null, tx), await givenIn(orgId, today(), tx)]
    const held = (id: string) => { const c = counts.get(id) ?? { judged: 0, bad: 0 }; return isHeld(c.judged, c.bad, limits.maxPercent) }
    const may = shareTips(waiting.map(w => ({ id: w.r.id, spotterId: w.r.spotterId, amountPesewas: w.r.amountPesewas, held: held(w.r.spotterId) })), given, { month: Number(rules.monthPesewas), person: limits.personPesewas })
    const made: string[] = []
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
      made.push(cardId)
    }
    return { made, cards: made.length, cash, waiting: waiting.length - made.length - cash }
  })
  for (const id of made) await sendCard(id).catch(e => console.error(`[tips] a reward's card wasn't sent: ${(e as Error).name}`))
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
  const earned = await earn(org.id, rules)
  const g = await give(org.id, rules)
  const told = await tellNews(org.id)
  return `${earned} earned, ${g.cards} cards, ${g.cash} for the payout list, ${g.waiting} waiting, ${told} pieces of news are out`
}
