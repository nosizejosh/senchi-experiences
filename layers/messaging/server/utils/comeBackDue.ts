import { and, eq, gt, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { comeBack, messageLog, whatsappStop } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { contactHash } from '~~/server/utils/whatsapp'
import { QUIET_OCCASIONS } from '../../../themes/shared/utils/occasions'
import { agreedToWhatsApp } from '../../shared/utils/comeBackMessage'
import { COME_BACK_KEYS, COME_BACK_RULES, COME_BACKS, COMES_ROUND, type ComeBackKey, type ComeBackRules } from '../../shared/utils/comeBackRules'

/**
 * Who a come-back rule may write to (#1099, D510, D511). **The only place that
 * picks them:** a guest is here only with a dated yes to offers from that very
 * number, on a "Tell me when" list or as they booked, in words that name WhatsApp, whatever the rule, its level or who
 * approved it. Looked at again as each message goes. docs/code/93-come-back-messages.md
 */
export interface ComeBackDue { bookingId: string, phone: string, personHash: string, slug: string, onDate: string, dueOn: string }

/** The trip happened, as How was it? counts it (notices.ts) */
const WENT = sql`('confirmed', 'balance_due', 'paid', 'completed')`
/** Asked for or booked, and not over */
const STANDS = sql`('requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid')`
/** Meta's code for someone who turned our marketing off in WhatsApp itself: no come-back message is ever tried again */
const OPTED_OUT = 131050
const listOf = (xs: Iterable<string>) => sql.join([...xs].map(x => sql`${x}`), sql`, `)
const after = (key: ComeBackKey, r: ComeBackRules) => key === 'quiet' ? sql`make_interval(days => ${r.quietDays}::int)` : sql`make_interval(months => ${key === 'company' ? r.companyMonths : r.anniversaryMonths}::int)`

/** Whose trip each rule is about */
const about = (key: ComeBackKey) => ({
  anniversary: sql`b.corporate_account_id is null and b.theme_slug in (${listOf(COMES_ROUND)}) and t.status = 'bookable'`,
  company: sql`exists (select 1 from corporate_account c where c.id = b.corporate_account_id and c.active) and t.status = 'bookable'`,
  // A first trip, and nothing since: no other of theirs that happened, whatever its day
  quiet: sql`b.corporate_account_id is null and not exists (select 1 from booking o where o.contact_phone = b.contact_phone and o.id <> b.id and o.status in ${WENT})`
})[key]

/**
 * The trips a rule is due a message about today whose guest agreed to it, the
 * longest due first. `bookingId`: that one alone, asked as it is sent: it was
 * due when it was claimed, so a wait changed since doesn't take it back.
 */
export async function agreedAndDue(key: ComeBackKey, now: Date, bookingId?: string): Promise<ComeBackDue[]> {
  if (!useRuntimeConfig().public.bookingOpen) return []
  const r = await rulesNow(COME_BACK_RULES)
  const today = now.toISOString().slice(0, 10)
  const due = sql`(b.on_date + ${after(key, r)})::date`
  const rows = (await getAdminDB().execute(sql`
    select b.id, b.contact_phone as phone, b.theme_slug as slug, b.on_date::text as "onDate", ${due}::text as "dueOn", yes.words as agreed
    from booking b join theme t on t.slug = b.theme_slug
    -- What this number last said about offers, as it joined a list or as it booked (#1331): a later sign-up without the
    -- tick, or a booking with the box left empty, takes the yes back. One that wasn't asked says nothing. A list's no counts
    -- from when we had it: its own time is the phone's, and a slow clock would put it before the yes it takes back
    join lateral (select a.agreed, a.words from (
      select s.consent_offers as agreed, case when s.consent_offers then s.consent_at at time zone 'UTC' else coalesce(s.received_at, s.consent_at at time zone 'UTC') end as at, s.consent_wording as words, s.id from interest_signup s
        where s.phone = b.contact_phone and s.forgotten_at is null and s.consent_at is not null
      union all
      select o.offers_agreed, o.offers_at, o.offers_wording, o.id from booking o
        where o.contact_phone = b.contact_phone and o.forgotten_at is null and o.offers_agreed is not null) a
      where a.at <= ${now.toISOString()}::timestamptz order by a.at desc, a.agreed, a.id desc limit 1) yes on yes.agreed
    where b.status in ${WENT} and b.contact_phone is not null and b.forgotten_at is null
      and b.theme_slug not in (${listOf(QUIET_OCCASIONS)})
      and ${bookingId ? sql`b.id = ${bookingId}::uuid` : sql`${due} between ${today}::date - ${r.windowDays}::int and ${today}::date`}
      -- Every stop called off is no trip, whatever the booking says
      and (not exists (select 1 from booking_line l where l.booking_id = b.id) or exists (select 1 from booking_line l where l.booking_id = b.id and l.status not in ('cancelled', 'declined')))
      and ${about(key)}
      and not exists (select 1 from booking n where n.contact_phone = b.contact_phone and n.id <> b.id and n.status in ${STANDS} and n.on_date >= ${today}::date)
    order by b.on_date, b.id limit 5000`)).rows as Array<{ id: string, phone: string, slug: string, onDate: string, dueOn: string, agreed: string | null }>
  return rows.filter(x => agreedToWhatsApp(x.agreed)).map(x => ({ bookingId: x.id, phone: x.phone, personHash: contactHash(x.phone), slug: x.slug, onDate: x.onDate, dueOn: x.dueOn }))
}

/** Of these numbers, the ones that said no to us on WhatsApp: STOP, or our marketing turned off there */
export async function saidNoToUs(hashes: string[]): Promise<Set<string>> {
  if (!hashes.length) return new Set()
  const db = getAdminDB()
  const [stops, off] = await Promise.all([
    db.select({ h: whatsappStop.contactHash }).from(whatsappStop).where(inArray(whatsappStop.contactHash, hashes)),
    db.select({ h: messageLog.toHash }).from(messageLog).where(and(inArray(messageLog.toHash, hashes), eq(messageLog.errorCode, OPTED_OUT)))
  ])
  return new Set([...stops, ...off].map(x => x.h!))
}

/**
 * The day up to which a rule's people were passed over, because somebody
 * declined the task. They aren't asked about again, and whoever is due after
 * that is a new task. One nobody answered in its time isn't a no: it is asked again
 */
async function passedOver(key: ComeBackKey): Promise<string> {
  const [r] = (await getAdminDB().execute(sql`select max((coalesce(decided_at, created_at) at time zone 'UTC')::date)::text as day from rule_run where playbook = ${COME_BACKS[key].playbook} and status = 'declined'`)).rows as Array<{ day: string | null }>
  return r?.day ?? ''
}

/** Everyone a rule would write to now: due and agreed, one a person, not told this year, nobody who replied, said STOP or was passed over, and no more than a day's */
export async function comeBacksDue(key: ComeBackKey, now = new Date()): Promise<ComeBackDue[]> {
  // Their latest trip speaks for a person with two
  const people = new Map((await agreedAndDue(key, now)).map(d => [d.personHash, d]))
  if (!people.size) return []
  const db = getAdminDB()
  const [no, had, passed, { mostPerDay }, today] = await Promise.all([
    saidNoToUs([...people.keys()]),
    db.select({ h: comeBack.personHash }).from(comeBack).where(and(eq(comeBack.rule, key), inArray(comeBack.personHash, [...people.keys()]), sql`(${comeBack.stoppedAt} is not null or ${comeBack.state} = 'waiting' or greatest(${comeBack.claimedAt}, ${comeBack.sentAt}) > ${now.toISOString()}::timestamptz - interval '1 year')`)),
    passedOver(key),
    rulesNow(COME_BACK_RULES),
    db.$count(comeBack, and(eq(comeBack.rule, key), gt(comeBack.claimedAt, sql`${now.toISOString()}::timestamptz - interval '1 day'`)))
  ])
  const told = new Set(had.map(x => x.h))
  return [...people.values()].filter(d => !no.has(d.personHash) && !told.has(d.personHash) && d.dueOn > passed).slice(0, Math.max(0, mostPerDay - today))
}

/** How many each rule would write to now, for the playbooks' measure */
export async function comeBackCounts(): Promise<Array<{ key: ComeBackKey, n: number }>> {
  const out = []
  for (const key of COME_BACK_KEYS) out.push({ key, n: (await comeBacksDue(key)).length })
  return out
}

/** What a rule remembers of a number, for the guest's own copy (#47): when each last wrote to them, and whether their reply ended it */
export async function comeBacksHeld(phone: string) {
  const rows = await getAdminDB().select({ about: comeBack.rule, sentAt: comeBack.sentAt, stoppedAt: comeBack.stoppedAt }).from(comeBack).where(and(eq(comeBack.personHash, contactHash(phone)), or(isNotNull(comeBack.sentAt), isNotNull(comeBack.stoppedAt))))
  return rows.map(r => ({ about: r.about, sentAt: r.sentAt, endedByYourReply: r.stoppedAt }))
}
