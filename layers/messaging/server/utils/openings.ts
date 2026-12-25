import { and, eq, inArray, sql } from 'drizzle-orm'
import { messageLog, whatsappStop } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import type { LogTarget } from '~~/server/utils/messageLog'
import { MessageRetry, notifyGuest } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { contactHash, whatsappOn, whatsappSettings } from '~~/server/utils/whatsapp'
import { bookableThemesMissingProducts } from '../../../themes/server/utils/themeAdmin'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { agreedToTexts, openingMessage } from '../../shared/utils/openingMessage'
import { MESSAGE_RULES } from '../../shared/utils/messageRules'
import { inDaylight } from '../../shared/utils/noticeTimes'
import { logLedger, toTell } from './notices'

/** Told in one run; the rest the minute after, so a long list goes out gently */
const PER_RUN = 50
/** People are told in the first days after it opens; after that it is old news */
const DAYS = 7

/**
 * "Tell me when" (#715, D339): once an occasion can be booked, everyone who
 * asked is told, once each, by WhatsApp when it is on, else by text if the
 * words they ticked say so, or by email. Runs each minute with or without WhatsApp. It writes to many people
 * at once, so every part must hold: the setting is on; the occasion is
 * bookable, booking is open and nothing in it is off sale; it has been so for
 * a while (a setting, so a page opened by mistake can be closed first); it is
 * the day's hours; the person asked before it opened, hasn't asked to be
 * forgotten and hasn't replied STOP; and nothing has gone to them about it.
 */
export async function tellOpenings (now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const open = !!useRuntimeConfig().public.bookingOpen
  // When each could first be booked, and not again: worked out here, since booking opens for all of them by a setting of
  // the site, and one with something off sale isn't really open. Closed for a while, the wait and the days start again
  const unready = Object.keys(open ? await bookableThemesMissingProducts() : {})
  const bookable = sql`(${open} and status = 'bookable' ${unready.length ? sql`and slug not in (${sql.join(unready.map(x => sql`${x}`), sql`, `)})` : sql``})`
  await db.execute(sql`update theme set opened_at = case when ${bookable} then ${now.toISOString()}::timestamptz end where (opened_at is null) = ${bookable}`)
  if (!open) return []
  const [rules, hours] = await Promise.all([rulesNow(MESSAGE_RULES), rulesNow(REMINDER_RULES)])
  if (rules.openings !== 'on') return []
  // With a stand-in Meta (tests, on localhost only) the day's hours are always open
  if (!inDaylight(now.getUTCHours() * 60 + now.getUTCMinutes(), hours) && !whatsappSettings().standIn) return []
  const rows = (await db.execute(sql`
    select i.id, i.phone, i.email, i.consent_wording as agreed, i.consent_at::date::text as asked, t.slug, t.name from interest_signup i join theme t on t.id = i.theme_id
    where t.opened_at between ${now.toISOString()}::timestamptz - make_interval(days => ${DAYS}) and ${now.toISOString()}::timestamptz - make_interval(mins => ${rules.openingWaitMinutes})
      and i.consent_at < t.opened_at at time zone 'UTC' and i.forgotten_at is null and (i.phone is not null or i.email is not null)
    order by i.consent_at limit 5000`)).rows as Array<{ id: string, phone: string | null, email: string | null, agreed: string | null, asked: string, slug: string, name: string }>
  if (!rows.length) return []
  const s = receiptSettings()
  const smsMissing = s.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  const out: string[] = []
  const byWhatsApp = whatsappOn()
  const all = rows.map(r => ({ ...r, subject: `${r.id}:${r.asked}`, textable: agreedToTexts(r.agreed) }))
  const [stops, had] = await Promise.all([
    db.select({ h: whatsappStop.contactHash }).from(whatsappStop),
    db.select({ subject: messageLog.subject, channel: messageLog.channel, status: messageLog.status, at: messageLog.createdAt }).from(messageLog).where(and(eq(messageLog.kind, 'occasion_open'), inArray(messageLog.subject, all.map(r => r.subject))))
  ])
  // STOP means no more: this one isn't about anything they've booked, so no text goes in its place either
  const stopped = new Set(stops.map(x => x.h))
  // On their phone already, by either: switching WhatsApp on or off between two tries never brings a second
  const reached = new Set(had.filter(h => h.channel !== 'email' && !['failed', 'not_configured', 'no_address'].includes(h.status)).map(h => h.subject))
  // Refused for a day: not tried for a week
  const givenUp = new Set(had.filter(h => now.getTime() - h.at.getTime() > 86_400_000).map(h => h.subject))
  // Left out before the run is filled, so none of these hold up the others
  const due = all.filter(r => !givenUp.has(r.subject))
    .map(r => ({ ...r, phone: r.phone && (byWhatsApp || r.textable) && !reached.has(r.subject) && !stopped.has(contactHash(r.phone)) ? r.phone : null }))
    .filter(r => r.phone || r.email)
  for (const r of (await toTell('occasion_open', due, now)).slice(0, PER_RUN)) {
    const target: LogTarget = { bookingId: null, code: '', audience: null, kind: 'occasion_open', subject: r.subject }
    const m = openingMessage({ occasion: r.name, slug: r.slug, base: s.base, appName: s.appName || 'Senchi Experiences' })
    try {
      const { summary } = await notifyGuest({
        kind: 'occasion_open',
        subject: r.subject,
        booking: { id: null, code: '', contactEmail: r.email, contactPhone: r.phone },
        payer: { isOrganiser: true, email: null, phone: null },
        ledger: logLedger(target),
        content: {
          whatsapp: () => m.template,
          sms: () => !r.textable ? { missing: ['their yes to texts'] } : smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: 'occasion_open' },
          email: () => s.missing.length ? { missing: s.missing } : { subject: m.subject, text: m.text, from: `${s.appName} <${s.from}>`, idempotencyKey: `occasion-open-${r.subject}` }
        }
      })
      out.push(`${r.slug}: ${summary}`)
    }
    catch (err) {
      if (!(err instanceof MessageRetry)) throw err
      out.push(`${r.slug}: ${err.message}`)
    }
  }
  return out
}
