import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { tip, tipSpotter } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { hasStopped, sendToPhone } from '~~/server/utils/messageLog'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { template } from '../../../messaging/shared/utils/templates'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { brandLead, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { isLateNews, latePlaces } from '../../shared/utils/tips'
import { TIP_RULES } from '../../shared/utils/tipRules'

/**
 * Tells whoever sent a tip that our answer is late (#1375, D539), R24's other
 * half. Off until **Say when our answer is late** is on, which waits for Meta
 * to approve `tip_late`. Once, for all the tips somebody sent on one day, as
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
  const { days } = await ruleLimits('R24')
  if (days == null) return 0
  const today = now.toISOString().slice(0, 10)
  const db = getAdminDB()
  const waiting = await db.select({ spotterId: tip.spotterId, day: sql<string>`${sameDay}::text` }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId))
    .where(and(eq(tip.organizationId, orgId), isNull(tip.verdict), isNotNull(tipSpotter.contact))).groupBy(tip.spotterId, sameDay).orderBy(sameDay)
  let told = 0
  for (const w of waiting.filter(w => isLateNews(w.day, today, Number(days)))) {
    // Looked at again as it goes: what was answered meanwhile isn't named, and a number forgotten since gets nothing
    const all = await db.select({ id: tip.id, name: tip.name, verdict: tip.verdict, contact: tipSpotter.contact }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId))
      .where(and(eq(tip.spotterId, w.spotterId), sql`${sameDay} = ${w.day}::date`)).orderBy(asc(tip.receivedAt), asc(tip.id))
    const late = all.filter(t => !t.verdict)
    const contact = all[0]?.contact
    if (!contact || !late.length || await hasStopped(contact)) continue
    const places = latePlaces(late.map(t => t.name))
    const s = await sendToPhone({ bookingId: null, code: '', audience: null, kind: 'tip_late', subject: `${all[0]!.id}:late` }, contact, template('tip_late', [places]), `${brandLead(siteBrand())}: we're still looking at ${places}. It is taking longer than we said, and we'll tell you what we find. Reply MY TIPS on WhatsApp to see where it stands.`)
    if (['sent', 'unclear'].includes(s.outcome)) told++
  }
  return told
}
