import { and, eq, gte, isNull, lt, ne } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { aroundAsk, aroundPerson, aroundTable, booking, bookingLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import type { LogTarget } from '~~/server/utils/messageLog'
import { notifyGuest } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { linkKeep } from '../../../booking/server/utils/retentionPeriods'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { logLedger } from '../../../messaging/server/utils/notices'
import { aroundNews, type AroundNews } from '../../shared/utils/aroundNews'
import { AROUND_RULES } from '../../shared/utils/aroundRules'
import { blockedPairs, hiddenPeople, hostsOffering, notOffered, today, tripOf } from './aroundPeople'

/**
 * Tells whoever opened a table that someone asked, and whoever asked that
 * they have a yes (#982, D410): by WhatsApp or a text, and email, through
 * `notifyGuest()` and the outbox (D88). Once for each ask, however often it
 * is taken back and asked again, and nobody with an ask still waiting hears
 * of the next. Looked at again as it is sent: someone who turned it off,
 * cancelled, was hidden or blocked in the meantime hears nothing.
 */
export const AROUND_TELL_QUEUE = 'around.tell'
export interface Tell { kind: AroundNews, ask: string }

/** Queues it; never throws, since the ask or the answer is saved and shows on the booking either way */
export async function tellAround(t: Tell): Promise<void> {
  try {
    await (await usePgBoss()).send(AROUND_TELL_QUEUE, t, { retryLimit: 4, retryDelay: 60, retryBackoff: true })
  }
  catch {
    console.error(`[around] ${t.kind} wasn't queued: it shows on the booking only`)
  }
}

export async function sendAroundNews(t: Tell): Promise<string> {
  const rules = await rulesNow(AROUND_RULES)
  if (rules.tell !== 'on') return `${t.kind}: messages are off`
  const db = getAdminDB()
  const opener = alias(aroundPerson, 'opener')
  const [a] = await db.select({ answer: aroundAsk.answer, withdrawnAt: aroundAsk.withdrawnAt, createdAt: aroundAsk.createdAt, closedAt: aroundTable.closedAt, openerId: opener.id, openerOff: opener.offAt, openerTrip: opener.bookingId, askerOff: aroundPerson.offAt, askerTrip: aroundPerson.bookingId })
    .from(aroundAsk).innerJoin(aroundTable, eq(aroundTable.id, aroundAsk.tableId)).innerJoin(opener, eq(opener.id, aroundTable.personId)).innerJoin(aroundPerson, eq(aroundPerson.id, aroundAsk.personId)).where(eq(aroundAsk.id, t.ask)).limit(1)
  const asked = t.kind === 'around_ask'
  if (!a || a.withdrawnAt || a.closedAt || a.openerOff || a.askerOff || (asked ? a.answer !== null : a.answer !== 'yes')) return `${t.kind}: nothing to say any more`
  const [mine, theirs] = await Promise.all([tripOf(asked ? a.openerTrip : a.askerTrip), tripOf(asked ? a.askerTrip : a.openerTrip)])
  if (!mine || !theirs) return `${t.kind}: no trip`
  const [hidden, hosts, apart] = [await hiddenPeople(), await hostsOffering([mine.hostId, theirs.hostId]), await blockedPairs()]
  if (notOffered(mine, rules, hosts, hidden) || notOffered(theirs, rules, hosts, hidden) || apart(mine, theirs)) return `${t.kind}: they aren't around any more`
  if (asked) {
    // Only an ask they can see and answer counts: not one from somebody gone since, nor at a table whose day is over
    const before = await db.select({ bookingId: aroundPerson.bookingId }).from(aroundAsk).innerJoin(aroundTable, eq(aroundTable.id, aroundAsk.tableId)).innerJoin(aroundPerson, eq(aroundPerson.id, aroundAsk.personId)).innerJoin(bookingLine, eq(bookingLine.id, aroundTable.lineId))
      .where(and(eq(aroundTable.personId, a.openerId), isNull(aroundTable.closedAt), isNull(aroundAsk.answer), isNull(aroundAsk.withdrawnAt), isNull(aroundPerson.offAt), gte(bookingLine.onDate, today()), ne(aroundAsk.id, t.ask), lt(aroundAsk.createdAt, a.createdAt))).limit(50)
    for (const x of before) {
      const trip = await tripOf(x.bookingId)
      if (trip && !notOffered(trip, rules, await hostsOffering([trip.hostId]), hidden) && !apart(mine, trip)) return `${t.kind}: they've an ask waiting already`
    }
  }
  const [b] = await db.select({ email: booking.contactEmail, phone: booking.contactPhone }).from(booking).where(eq(booking.id, mine.id)).limit(1)
  const s = receiptSettings()
  const m = aroundNews(t.kind, { brand: s.brand, base: s.base, path: `${mine.code}?token=${encodeURIComponent(bookingToken(mine.id, mine.onDate, await linkKeep()))}` })
  const target: LogTarget = { bookingId: mine.id, code: mine.code, audience: 'guest', kind: t.kind, subject: t.ask }
  const smsMissing = s.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  const { summary } = await notifyGuest({
    kind: t.kind,
    subject: t.ask,
    booking: { id: mine.id, code: mine.code, contactEmail: b?.email ?? null, contactPhone: b?.phone ?? null },
    payer: { isOrganiser: true, email: null, phone: null },
    ledger: logLedger(target),
    content: {
      whatsapp: () => m.template,
      sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: `${t.kind} for ${mine.code}` },
      email: () => s.missing.length ? { missing: s.missing } : { subject: m.subject, text: m.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `${t.kind}-${t.ask}` }
    }
  })
  return summary
}
