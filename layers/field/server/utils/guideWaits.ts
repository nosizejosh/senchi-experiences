import { and, eq, inArray, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { guidePage, guideWait, messageLog, whatsappStop } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import type { LogTarget } from '~~/server/utils/messageLog'
import { MessageRetry, notifyGuest } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { contactHash, whatsappOn, whatsappSettings } from '~~/server/utils/whatsapp'
import { privacyVersionNow } from '../../../booking/server/utils/privacyVersionNow'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { logLedger, toTell } from '../../../messaging/server/utils/notices'
import { MESSAGE_RULES } from '../../../messaging/shared/utils/messageRules'
import { inDaylight } from '../../../messaging/shared/utils/noticeTimes'
import { agreedToTexts, guideOpeningMessage } from '../../../messaging/shared/utils/openingMessage'
import { checkConsentToken } from '../../../themes/server/utils/consentToken'
import { guideConsentSentence, guidePath } from '../../shared/utils/guide'
import { guideBookable, guideOn, guideRefusal, guideShown } from './guide'

/**
 * Tell me when (#1128, D516): somebody leaves a number or an email on a place
 * that can't be booked yet, with what they agreed to and when (R35), and is
 * told once, when it goes on sale.
 */
export interface Asked { page: string, phone: string | null, email: string | null, wording: string, token: string | undefined, at: Date, /** The ask this one puts right, by what its answer gave: a number typed wrong is told nothing */ instead: string | undefined }

/** An ask this much older than now was kept on a phone with no signal (D150) */
const KEPT_MS = 60_000

/** Keeps it. The same number or email again is the same person, with their newest yes. The answer never says which: what it gives, to put the number right with, is the ask's own id or one of nobody's */
export async function askToBeTold(a: Asked): Promise<string> {
  const s = await guideOn() ? (await guideShown()).shown.find(x => x.page.slug === a.page) : undefined
  if (!s) throw guideRefusal(404, 'This place isn\'t on the guide any more.')
  // Agreed before it went on sale and sent after, from a phone with no signal: kept, and told as the others are
  const before = s.page.openedAt ? a.at < s.page.openedAt : a.at.getTime() < Date.now() - KEPT_MS
  if (guideBookable(s) && !before) throw guideRefusal(409, `You can book ${s.page.title} now.`, { bookable: true })
  const sentence = guideConsentSentence(s.page.title)
  // The words the page showed, and the privacy notice it was made with, when its signature proves it (D133, D174)
  const signed = checkConsentToken(guidePath(a.page), a.wording, a.token)
  if (!signed && a.wording.trim() !== sentence) throw guideRefusal(409, 'The words on this page changed since you opened it. Reload the page and tick the box again.')
  const agreed = { consentAt: a.at, consentWording: a.wording.trim(), consentVersion: signed ?? await privacyVersionNow() }
  // One kept on a phone can come after a newer one: the newer yes stands
  const newer = { set: agreed, setWhere: sql`${guideWait.consentAt} < excluded.consent_at` }
  const row = { ...agreed, organizationId: s.page.organizationId, pageId: s.page.id }
  return await getAdminDB().transaction(async (tx) => {
    // Only an ask of the last hour, by an id nobody can guess: never somebody else's
    if (a.instead) await tx.delete(guideWait).where(and(eq(guideWait.id, a.instead), eq(guideWait.pageId, s.page.id), sql`${guideWait.createdAt} > now() - make_interval(hours => 1)`))
    const mine = { id: guideWait.id, made: sql<boolean>`(xmax = 0)` }
    const [kept] = a.phone
      ? await tx.insert(guideWait).values({ ...row, phone: a.phone }).onConflictDoUpdate({ target: [guideWait.pageId, guideWait.phone], targetWhere: isNotNull(guideWait.phone), ...newer }).returning(mine)
      : await tx.insert(guideWait).values({ ...row, email: a.email!.toLowerCase() }).onConflictDoUpdate({ target: [guideWait.pageId, guideWait.email], targetWhere: isNotNull(guideWait.email), ...newer }).returning(mine)
    return kept?.made ? kept.id : uuidv7()
  })
}

/** A line in the log that reached nobody */
const NOT_TOLD: Array<typeof messageLog.$inferSelect['status']> = ['failed', 'not_configured', 'no_address']
/** Told in one run; the rest the minute after */
const PER_RUN = 50
/** People are told in the first days after it goes on sale; after that it is old news */
const DAYS = 7
/** Looked at in one run */
const LOOK_AT = 5000

/** Who has had their message about one of these pages, and when */
const toldElsewhere = (pageIds: string[]) => getAdminDB().select({ waitId: guideWait.id, pageId: guideWait.pageId, contact: sql<string>`coalesce(${guideWait.phone}, ${guideWait.email})`, at: messageLog.createdAt })
  .from(guideWait).innerJoin(messageLog, and(eq(messageLog.kind, 'guide_open'), sql`split_part(${messageLog.subject}, ':', 1) = ${guideWait.id}::text`, notInArray(messageLog.status, NOT_TOLD)))
  .where(and(inArray(guideWait.pageId, pageIds), isNull(guideWait.forgottenAt)))

/**
 * Everyone who asked about a place is told once it can be booked, by
 * WhatsApp when it is on, else by text, or by email. As for an occasion
 * (D339), and by its settings: every part must hold. The guide is on; the page
 * is on it; booking is open and the place has been on sale for a while, so
 * one put on sale by mistake can be taken off first; it is the day's hours;
 * they asked before it opened, haven't been forgotten and haven't replied STOP.
 * One message a person, also when two pages turned out to be one place.
 */
export async function tellGuideOpenings(now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const open = await guideOn() && !!useRuntimeConfig().public.bookingOpen
  const { orgId, shown, entries } = open ? await guideShown() : { orgId: '', shown: [], entries: [] }
  const ready = shown.filter(guideBookable)
  /** A page whose place is another page's too, since two reports were merged: who asked there is told of the one that shows */
  const pages = ready.length ? await db.select({ id: guidePage.id, entryId: guidePage.entryId }).from(guidePage).where(eq(guidePage.organizationId, orgId)) : []
  const of = new Map(ready.flatMap(s => pages.filter(p => s.facts.ids.includes(p.entryId)).map(p => [p.id, s] as const)))
  const ids = [...of.keys()]
  // The day it went on sale, once; off sale for a while, the wait and the days start again. Never `updated_at`: nobody changed its words
  await db.execute(sql`update guide_page set opened_at = null where opened_at is not null ${ids.length ? sql`and id not in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)})` : sql``}`)
  if (ids.length) await db.execute(sql`update guide_page set opened_at = ${now.toISOString()}::timestamptz where opened_at is null and id in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)})`)
  if (!ids.length || !entries.length) return []
  const [rules, hours] = await Promise.all([rulesNow(MESSAGE_RULES), rulesNow(REMINDER_RULES)])
  if (rules.openings !== 'on') return []
  // With a stand-in Meta (tests, on localhost only) the day's hours are always open
  if (!inDaylight(now.getUTCHours() * 60 + now.getUTCMinutes(), hours) && !whatsappSettings().standIn) return []
  const rows = await db.select({ id: guideWait.id, pageId: guideWait.pageId, phone: guideWait.phone, email: guideWait.email, agreed: guideWait.consentWording, consentAt: guideWait.consentAt, asked: sql<string>`(${guideWait.consentAt} at time zone 'UTC')::date::text` })
    .from(guideWait).innerJoin(guidePage, eq(guidePage.id, guideWait.pageId))
    .where(and(inArray(guideWait.pageId, ids), isNull(guideWait.forgottenAt), or(isNotNull(guideWait.phone), isNotNull(guideWait.email)), sql`${guideWait.consentAt} < ${guidePage.openedAt}`,
      sql`${guidePage.openedAt} between ${now.toISOString()}::timestamptz - make_interval(days => ${DAYS}) and ${now.toISOString()}::timestamptz - make_interval(mins => ${rules.openingWaitMinutes})`))
    .orderBy(guideWait.consentAt).limit(LOOK_AT)
  if (!rows.length) return []
  const all = rows.map(r => ({ ...r, place: of.get(r.pageId)!, subject: `${r.id}:${r.asked}`, textable: agreedToTexts(r.agreed) }))
  const [stops, had] = await Promise.all([
    db.select({ h: whatsappStop.contactHash }).from(whatsappStop),
    db.select({ subject: messageLog.subject, channel: messageLog.channel, status: messageLog.status, at: messageLog.createdAt }).from(messageLog).where(and(eq(messageLog.kind, 'guide_open'), inArray(messageLog.subject, all.map(r => r.subject))))
  ])
  const stopped = new Set(stops.map(x => x.h))
  const reached = new Set(had.filter(h => h.channel !== 'email' && !NOT_TOLD.includes(h.status)).map(h => h.subject))
  const givenUp = new Set(had.filter(h => now.getTime() - h.at.getTime() > 86_400_000).map(h => h.subject))
  // One a person and a place: the line with something in the ledger, else the first
  const began = new Set(had.map(h => h.subject))
  const person = new Map<string, string>()
  for (const r of [...all].sort((a, b) => Number(began.has(b.subject)) - Number(began.has(a.subject)))) {
    const who = `${r.place.page.id} ${r.phone ?? r.email!.toLowerCase()}`
    if (!person.has(who)) person.set(who, r.subject)
  }
  const mine = new Set(person.values())
  /** Told of this place since they last asked, on another page of it: two reports put together later are still one place (D516) */
  const told = await toldElsewhere(ids)
  const byWhatsApp = whatsappOn()
  const due = all.filter(r => mine.has(r.subject) && !givenUp.has(r.subject) && !told.some(t => t.waitId !== r.id && t.contact === (r.phone ?? r.email) && of.get(t.pageId) === r.place && t.at > r.consentAt))
    .map(r => ({ ...r, phone: r.phone && (byWhatsApp || r.textable) && !reached.has(r.subject) && !stopped.has(contactHash(r.phone)) ? r.phone : null }))
    .filter(r => r.phone || r.email)
  const s = receiptSettings()
  const smsMissing = s.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  const out: string[] = []
  for (const r of (await toTell('guide_open', due, now)).slice(0, PER_RUN)) {
    const target: LogTarget = { bookingId: null, code: '', audience: null, kind: 'guide_open', subject: r.subject }
    const m = guideOpeningMessage({ place: r.place.page.title, product: r.place.facts.product!.slug, base: s.base, brand: s.brand })
    try {
      const { summary } = await notifyGuest({
        kind: 'guide_open',
        subject: r.subject,
        booking: { id: null, code: '', contactEmail: r.email, contactPhone: r.phone },
        payer: { isOrganiser: true, email: null, phone: null },
        ledger: logLedger(target),
        content: {
          whatsapp: () => m.template,
          sms: () => !r.textable ? { missing: ['their yes to texts'] } : smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: 'guide_open' },
          email: () => s.missing.length ? { missing: s.missing } : { subject: m.subject, text: m.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `guide-open-${r.subject}` }
        }
      })
      out.push(`${r.place.page.slug}: ${summary}`)
    }
    catch (err) {
      if (!(err instanceof MessageRetry)) throw err
      out.push(`${r.place.page.slug}: ${err.message}`)
    }
  }
  return out
}
