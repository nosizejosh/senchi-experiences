import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { tip, tipSpotter } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { hasStopped, sendToPhone } from '~~/server/utils/messageLog'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { templateStatuses } from '~~/server/utils/whatsapp'
import { monthDay } from '../../../catalogue/shared/utils/stayNights'
import { template } from '../../../messaging/shared/utils/templates'
import { ruleLimitsOn } from '../../../rules/server/utils/rulebook'
import { brandLead, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { isLateNews, latePlaces } from '../../shared/utils/tips'
import { TIP_RULES } from '../../shared/utils/tipRules'

/**
 * Tells whoever sent a tip that our answer is late (#1375, D539), R24's other
 * half. Off until **Say when our answer is late** is on, and nothing goes, by
 * text either, until Meta says that `tip_late` is approved. Late is by the days
 * they were told: R24 as it was on the day they sent it, and only for a tip we
 * have stopped asking about, which is when we name them. Once, for all the tips somebody sent on one day, as
 * they come late together: `message_log` holds that by the day's first tip.
 * Only to the number they came from, never after a STOP, and only in the days
 * just after, so switching it on writes about nothing old. Called by
 * `runTips()`, in the daytime.
 */
/** The tips of one day that a message is about: whoever sent the first sent them all */
const sameDay = sql`(${tip.receivedAt} at time zone 'UTC')::date`

export async function tellLate(orgId: string, now = new Date()): Promise<number> {
  const rules = await rulesNow(TIP_RULES)
  if (rules.tips !== 'on' || rules.late !== 'on') return 0
  const today = now.toISOString().slice(0, 10)
  const db = getAdminDB()
  const maybe = await db.select({ spotterId: tip.spotterId, day: sql<string>`${sameDay}::text` }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId))
    .where(and(eq(tip.organizationId, orgId), isNull(tip.verdict), isNull(tip.asking), isNotNull(tipSpotter.contact))).groupBy(tip.spotterId, sameDay).orderBy(sameDay)
  const promised = new Map<string, number | null>()
  for (const { day } of maybe) if (!promised.has(day)) promised.set(day, (await ruleLimitsOn('R24', day)).days as number | null)
  const waiting = maybe.filter(w => promised.get(w.day) != null && isLateNews(w.day, today, Number(promised.get(w.day))))
  // Not knowing is no yes: they are looked at again within the hour, for as long as it is news
  if (!waiting.length || (await templateStatuses())?.tip_late !== 'APPROVED') return 0
  let told = 0
  for (const w of waiting) {
    // Looked at again as it goes: what was answered meanwhile isn't named, and a number forgotten since gets nothing
    const all = await db.select({ id: tip.id, name: tip.name, verdict: tip.verdict, asking: tip.asking, contact: tipSpotter.contact }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId))
      .where(and(eq(tip.spotterId, w.spotterId), sql`${sameDay} = ${w.day}::date`)).orderBy(asc(tip.receivedAt), asc(tip.id))
    const late = all.filter(t => !t.verdict && !t.asking)
    const contact = all[0]?.contact
    if (!contact || !late.length || await hasStopped(contact)) continue
    const places = latePlaces(late.map(t => t.name))
    const text = `${brandLead(siteBrand())}: our answer about what you told us of on ${monthDay(w.day)} is taking longer than we said. We're still looking, and there is nothing you need to do. Reply MY TIPS on WhatsApp to see where it stands.`
    // The text names none of them: it can go a day after this, when one has had its answer
    const s = await sendToPhone({ bookingId: null, code: '', audience: null, kind: 'tip_late', subject: `${all[0]!.id}:late` }, contact, template('tip_late', [places]), text)
    if (['sent', 'unclear'].includes(s.outcome)) told++
  }
  return told
}
