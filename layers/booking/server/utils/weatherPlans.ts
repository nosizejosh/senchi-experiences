/**
 * Weather-aware plans (#135, D181). Forecasts from MET Norway's
 * Locationforecast for each outdoor stop of a booked trip in the next 7 days
 * (once a day, every hour on the day); a warning to the guest once per stop
 * when the forecast crosses the partner's lines; the guest asks for another
 * departure that day, and the partner says yes or no, on their Home, or by
 * staff on the booking's page for a partner with no login yet (#536, D229).
 * Nothing moves without a yes; the guest is told the answer by text and
 * email. Off until NUXT_WEATHER_USER_AGENT is set: MET Norway's terms need an
 * identifying User-Agent with a contact.
 */
import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { booking, bookingLine, hold, member, partnerProfile, product, scheduleException, scheduleRule, slot, user as userTable } from '~~/server/database/schema'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { gsmText } from '~~/server/utils/sms'
import { sendTemplate, sendToPhone } from '~~/server/utils/messageLog'
import { weatherWhatsApp } from '../../../messaging/shared/utils/guestMessages'
import { safeSubject } from '~~/server/utils/outbox'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { notifyGuest, type Ledger } from '~~/server/utils/notify'
import { whatsappOn } from '~~/server/utils/whatsapp'
import { receiptSettings } from '../../shared/utils/receipt'
import { shortDay } from '../../shared/utils/partnerPortal'
import { lineWeather, moveAnswerMessage, moveNotice, moveStaffNotice, parseMetCompact, weatherClashes, weatherDue, weatherWarning, weatherWords, type WeatherHour } from '../../shared/utils/weather'
import { emailOutcome, TRY_AGAIN_MINUTES } from '../../shared/utils/weatherChange'
import { attentionRecipients } from './attention'
import { changeCovers } from './changeCovers'
import { emailOnce, needsCall, phoneOnce, raiseUntold, type Sent } from './sendOnce'
import { bookingToken } from './bookingLink'
import { linkKeep } from './retentionPeriods'
import { moveTemplate } from '../../../messaging/shared/utils/partnerMessages'
import { BookingError } from './submitBooking'

export const WEATHER_QUEUE = 'booking.weather'
const MET_BASE = 'https://api.met.no/weatherapi/locationforecast/2.0'

/** On when a User-Agent is set; the base is MET Norway's, or a stand-in on localhost outside production (the smoke test) */
export function weatherConfig(env: Record<string, string | undefined> = process.env) {
  const ua = String(env.NUXT_WEATHER_USER_AGENT || '').trim()
  const asked = String(env.NUXT_WEATHER_API_BASE || '').trim().replace(/\/$/, '')
  const local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(asked) && env.NUXT_SITE_ENV !== 'production'
  return { on: !!ua, ua, base: local ? asked : MET_BASE }
}

/* MET Norway asks for few calls: one per place (4 decimals at most) until its Expires, at most an hour */
const cache = new Map<string, { until: number, hours: WeatherHour[], failed?: string }>()
export async function forecastHours(lat: number, lng: number): Promise<WeatherHour[]> {
  const c = weatherConfig()
  if (!c.on) return []
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`
  const hit = cache.get(key)
  if (hit && hit.until > Date.now()) {
    if (hit.failed) throw new Error(hit.failed)
    return hit.hours
  }
  // A place whose forecast failed isn't asked again for 30 minutes, however many stops share it
  const fail = (why: string) => {
    cache.set(key, { until: Date.now() + 30 * 60_000, hours: [], failed: why })
    return new Error(why)
  }
  const res = await fetch(`${c.base}/compact?lat=${lat.toFixed(3)}&lon=${lng.toFixed(3)}`, { headers: { 'user-agent': c.ua, 'accept': 'application/json' }, signal: AbortSignal.timeout(10_000) })
    .catch((err: Error) => { throw fail(`forecast unreachable: ${String(err.message).slice(0, 40)}`) })
  if (!res.ok) throw fail(`forecast answered ${res.status}`)
  const hours = parseMetCompact(await res.json())
  const expires = Date.parse(res.headers.get('expires') ?? '')
  cache.set(key, { until: Math.min(Number.isNaN(expires) ? Infinity : expires, Date.now() + 3_600_000), hours })
  return hours
}

interface DueRow {
  line_id: string, booking_id: string, organization_id: string, code: string, on_date: string, start_time: string, label: string, product_id: string, product_slug: string,
  units: number | null, lat: number, lng: number, duration_minutes: number | null, notice_hours: number, rain: number | null, wind: number | null,
  weather: { checkedAt?: string } | null, weather_told: Record<string, string> | null, weather_kept_at: string | null, move_asked_at: string | null,
  contact_email: string | null, contact_phone: string | null, booking_date: string, answerable: boolean
}

const today = (now: Date) => now.toISOString().slice(0, 10)

/** A product's slots for one day, made from its schedule where the nightly sync hasn't yet (as submit does). `db`: the transaction this runs inside, so it never waits on a second connection */
export async function ensureSlots(productId: string, onDate: string, db: Pick<ReturnType<typeof getAdminDB>, 'select' | 'insert'> = getAdminDB()) {
  const [p] = await db.select({ organizationId: product.organizationId }).from(product).where(eq(product.id, productId)).limit(1)
  if (!p) return
  const rules = await db.select().from(scheduleRule).where(eq(scheduleRule.productId, productId))
  const exceptions = await db.select().from(scheduleException).where(and(eq(scheduleException.productId, productId), eq(scheduleException.onDate, onDate)))
  const made = slotsFor(rules, exceptions, onDate, 1)
  if (made.length) await db.insert(slot).values(made.map(m => ({ organizationId: p.organizationId, productId, ...m }))).onConflictDoNothing({ target: [slot.productId, slot.onDate, slot.startTime] })
}

/** The departures of a product on a day, each with whether `quantity` more fit and how many are free (the line's own places count as its) */
export async function departuresWithRoom(productId: string, onDate: string, quantity: number, ownLineId: string): Promise<Array<{ time: string, room: boolean, free: number }>> {
  await ensureSlots(productId, onDate)
  const rows = (await getAdminDB().execute(sql`
    select s.start_time, s.closed, s.capacity, s.booked,
      coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'active' and h.expires_at > now()), 0)::int as held_live,
      coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'converted' and h.booking_line_id = ${ownLineId}::uuid), 0)::int as own
    from slot s where s.product_id = ${productId}::uuid and s.on_date = ${onDate}::date and s.start_time <> ''
    order by s.start_time`)).rows as Array<{ start_time: string, closed: boolean, capacity: number, booked: number, held_live: number, own: number }>
  return rows.map((r) => {
    const free = r.closed ? 0 : Math.max(0, r.capacity - (r.booked - r.own) - r.held_live)
    return { time: r.start_time.slice(0, 5), room: !r.closed && free >= quantity, free }
  })
}

/**
 * The departures a stop could move to (D181): each other departure that day
 * with room, that starts at least the product's notice ahead of now and
 * doesn't overlap the booking's other stops that day. A departure that fails
 * any of these has no room as far as the guest is concerned.
 */
async function movableDepartures(l: { id: string, bookingId: string, productId: string, onDate: string, units: number | null }, minutes: number | null, noticeHours: number, now: Date) {
  const departures = await departuresWithRoom(l.productId, l.onDate, await lineQuantity(l.id, l.units), l.id)
  const others = (await getAdminDB().execute(sql`
    select l.start_time, p.duration_minutes from booking_line l left join product p on p.id = l.product_id
    where l.booking_id = ${l.bookingId}::uuid and l.id <> ${l.id}::uuid and l.on_date = ${l.onDate}::date and l.start_time <> '' and l.status not in ('cancelled', 'declined')`)).rows as Array<{ start_time: string, duration_minutes: number | null }>
  const busy = others.map(o => ({ time: o.start_time.slice(0, 5), minutes: o.duration_minutes }))
  const earliest = now.getTime() + noticeHours * 3_600_000
  return departures.map(d => ({ time: d.time, room: d.room && Date.parse(`${l.onDate}T${d.time}:00Z`) >= earliest && !weatherClashes(d.time, minutes, busy) }))
}

/** How many places a line takes (its converted holds), else its units, else 1 */
async function lineQuantity(lineId: string, units: number | null): Promise<number> {
  const [r] = (await getAdminDB().execute(sql`select coalesce(max(quantity), 0)::int as q from hold where booking_line_id = ${lineId}::uuid and status = 'converted'`)).rows as Array<{ q: number }>
  return r?.q || units || 1
}

/** A message to the guest about one stop, once per channel, recorded on the line: the warning (weather_told) or the move's answer (move_answer_told, #536). `at`: the day and time it is about */
function lineLedger(lineId: string, at: { date: string, time: string }, column: 'weather_told' | 'move_answer_told' = 'weather_told', again: string[] = ['failed', 'not_configured']): Ledger {
  const db = getAdminDB()
  const col = sql.raw(column)
  const retry = sql.join(again.map(a => sql`${a}`), sql`, `)
  // Not on a stop that moved meanwhile: its record was cleared, and its new time has its own news (#817, D349)
  const still = sql`id = ${lineId}::uuid and on_date = ${at.date}::date and start_time = ${at.time}`
  return {
    async claim(channel) {
      const got = (await db.execute(sql`
        update booking_line set ${col} = coalesce(${col}, '{}'::jsonb) || jsonb_build_object(${channel}::text, 'sending')
        where ${still} and (${col} is null or ${col}->>${channel}::text is null or ${col}->>${channel}::text in (${retry}))
        returning id`)).rows[0]
      if (got) return { claimed: true }
      const [now] = (await db.execute(sql`select ${col}->>${channel}::text as s from booking_line where id = ${lineId}::uuid`)).rows as Array<{ s: string | null }>
      return { claimed: false, status: now?.s ?? 'sending' }
    },
    async mark(channel, status) {
      await db.execute(sql`update booking_line set ${col} = coalesce(${col}, '{}'::jsonb) || jsonb_build_object(${channel}::text, ${status}::text) where ${still}`)
    },
    /**
     * Else the job finds nothing on the line and takes it up again every run
     * (#817, D349). A text refused before isn't tried again, so its `failed`
     * goes.
     */
    async noteWhatsApp(status) {
      await db.execute(sql`
        update booking_line set ${col} = (case when ${col}->>'sms' = 'failed' then ${col} - 'sms' else coalesce(${col}, '{}'::jsonb) end) || jsonb_build_object('whatsapp', ${status}::text)
        where ${still}`)
    }
  }
}

/**
 * A weather message WhatsApp still owes the guest (#831, D362): Meta said to
 * wait and no text covered it (a number outside Ghana has no text to fall
 * back on), or the send crashed. The jobs find their work in their own
 * record, which has nothing left to do, so they look here too, 10 minutes
 * after the last try as `toTell()` does. Not to a number that replied STOP.
 */
const whatsappOwes = (kind: 'weather_alert' | 'weather_move_answer' | 'weather_change', subject: SQL): SQL => whatsappOn()
  ? sql`exists (select 1 from message_log m where ${left(kind, subject)})`
  : sql`false`

const uncovered = (kind: string, subject: SQL) => sql`m.kind = ${kind} and m.channel = 'whatsapp' and m.subject = ${subject} and m.cover is null
  and not exists (select 1 from whatsapp_stop w where w.contact_hash = m.to_hash)`
const left = (kind: string, subject: SQL) => sql`${uncovered(kind, subject)}
  and m.updated_at < now() - make_interval(mins => ${TRY_AGAIN_MINUTES}) and (m.status = 'sending' or (m.status = 'failed' and m.retry))`

/**
 * Whether a message a job has begun is due again (#831, D362): a text or
 * email was refused, as before, unless Meta said to wait too: then all of it
 * waits its 10 minutes, or Meta would be asked every minute.
 */
export const dueAgain = (kind: Parameters<typeof whatsappOwes>[0], subject: SQL, told: SQL): SQL => sql`(
  (exists (select 1 from jsonb_each_text(${told}) t where t.value = 'failed') and not ${whatsappOn() ? sql`exists (select 1 from message_log m where ${uncovered(kind, subject)} and m.status = 'failed' and m.retry)` : sql`false`})
  or ${whatsappOwes(kind, subject)})`

/** The same for one message, taking what WhatsApp owes; `failed`: a text or email of it was refused */
export async function takeAgain(kind: Parameters<typeof whatsappOwes>[0], subject: string, failed: boolean): Promise<boolean> {
  if (failed) {
    const [r] = whatsappOn() ? (await getAdminDB().execute(sql`select 1 from message_log m where ${uncovered(kind, sql`${subject}`)} and m.status = 'failed' and m.retry`)).rows : []
    if (!r) return true
  }
  return takeOwed(kind, subject)
}

/**
 * Takes such a message for this run, once in 10 minutes whatever comes of it
 * and however many servers run the job. A crashed send becomes one Meta put
 * off, which `sendTemplate()` may claim again.
 */
async function takeOwed(kind: Parameters<typeof whatsappOwes>[0], subject: string): Promise<boolean> {
  if (!whatsappOn()) return false
  return !!(await getAdminDB().execute(sql`update message_log m set status = 'failed', retry = true, updated_at = now() where ${left(kind, sql`${subject}`)} returning m.id`)).rows[0]
}

type Warned = Pick<DueRow, 'line_id' | 'booking_id' | 'code' | 'on_date' | 'start_time' | 'label' | 'contact_email' | 'contact_phone' | 'booking_date'>
const warningSubject = (r: Pick<DueRow, 'line_id' | 'on_date' | 'start_time'>) => `${r.line_id}:${r.on_date}:${r.start_time ?? ''}`

/** The warning (D181), on the channels it hasn't gone by; the job log's words */
async function warnGuest(r: Warned, w: Parameters<typeof weatherWords>[0] & { better: { time: string } | null, askable: boolean }, lines: Parameters<typeof weatherWords>[1], s: ReturnType<typeof receiptSettings>): Promise<string> {
  const bookingLink = `${s.base}/booking/${r.code}?token=${encodeURIComponent(bookingToken(r.booking_id, r.booking_date, await linkKeep()))}`
  const msg = weatherWarning({
    label: r.label,
    day: shortDay(r.on_date),
    time: r.start_time.slice(0, 5),
    words: weatherWords(w, lines),
    better: w.better?.time ?? null,
    askable: w.askable,
    link: bookingLink,
    brand: s.brand
  })
  const smsMissing = s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
  const { summary } = await notifyGuest({
    kind: 'weather_alert',
    // The day and time too: a stop that moved is warned about afresh
    subject: warningSubject(r),
    booking: { id: r.booking_id, code: r.code, contactEmail: r.contact_email, contactPhone: r.contact_phone },
    payer: { isOrganiser: true, email: null, phone: null },
    ledger: lineLedger(r.line_id, { date: r.on_date, time: r.start_time }),
    content: {
      email: () => s.missing.length ? { missing: s.missing } : { subject: msg.subject, text: msg.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `weather-${r.line_id}-${r.on_date}-${r.start_time}` },
      sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(msg.sms), label: `Weather for ${r.code}` },
      whatsapp: () => weatherWhatsApp(r.code, msg.sms, s.brand, bookingLink)
    }
  }).catch((err: Error) => ({ summary: `warning failed: ${String(err.message).slice(0, 60)}` }))
  return summary
}

/**
 * Every minute (#831, D362): a warning WhatsApp still owes the guest, since
 * the hourly job looks at a stop only once a day. From the forecast on the
 * stop, and only while it still says so: before the stop starts, on a booking
 * going ahead, and not once the guest kept the time or asked for anything.
 */
export async function tellWarningsAgain(now = new Date()): Promise<string[]> {
  if (!whatsappOn() || !weatherConfig().on) return []
  const rows = (await getAdminDB().execute(sql`
    select l.id as line_id, l.booking_id, b.code, l.on_date::text as on_date, l.start_time, l.label, l.weather, p.weather_rain_mm as rain, p.weather_wind_kmh as wind, b.contact_email, b.contact_phone, b.on_date::text as booking_date
    from booking_line l join booking b on b.id = l.booking_id join product p on p.id = l.product_id
    where b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid') and l.status not in ('cancelled', 'declined')
      and (l.weather->>'over')::boolean and l.weather_kept_at is null and l.move_asked_at is null and l.start_time <> '' and l.on_date + l.start_time::time > now() at time zone 'UTC'
      and not exists (select 1 from weather_change c where ${changeCovers(sql`l.id`)} and c.status in ('asked', 'held'))
      and ${whatsappOwes('weather_alert', sql`l.id::text || ':' || l.on_date::text || ':' || l.start_time`)}
    order by l.on_date, l.start_time limit 50`)).rows as unknown as Array<Warned & { weather: Parameters<typeof warnGuest>[1] & { askable?: boolean }, rain: number | null, wind: number | null }>
  const s = receiptSettings()
  const out: string[] = []
  for (const r of rows) {
    if (!await takeOwed('weather_alert', warningSubject(r))) continue
    out.push(`${r.code}: ${await warnGuest(r, { ...r.weather, askable: !!r.weather.askable && r.on_date > today(now) }, { rainMm: r.rain == null ? null : Number(r.rain), windKmh: r.wind }, s)}`)
  }
  return out
}

/**
 * The hourly job: every outdoor stop with a place and a line set, on a
 * booking that is going ahead, within 7 days, due a look. Saves the forecast
 * on the line; when it crosses a line and the guest hasn't kept the time or
 * asked to move, warns the guest once. On the day the warning offers no move
 * ("ask us"); before it every stop can be asked, whoever answers (#536). A place whose
 * forecast fails is left for 30 minutes. One log line per stop, no contacts.
 */
export async function checkWeather(now = new Date()): Promise<string[]> {
  if (!weatherConfig().on) return []
  const db = getAdminDB()
  const day = today(now)
  const rows = (await db.execute(sql`
    select l.id as line_id, l.booking_id, l.organization_id, b.code, l.on_date::text as on_date, l.start_time, l.label, p.id as product_id, l.product_slug, l.units,
      p.lat, p.lng, p.duration_minutes, p.notice_hours, p.weather_rain_mm as rain, p.weather_wind_kmh as wind, l.weather, l.weather_told, l.weather_kept_at, l.move_asked_at,
      b.contact_email, b.contact_phone, b.on_date::text as booking_date,
      -- The partner answers on their Home, or staff record it for them (#536, D229); a stop with no supplier has nobody to ask
      (l.supplier_organization_id is not null) as answerable
    from booking_line l join booking b on b.id = l.booking_id join product p on p.id = l.product_id
    where b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid') and l.status not in ('cancelled', 'declined')
      -- An in-stay order isn't a stop of the trip: the host does it or refunds it (#66, D312)
      and l.stay_order_id is null
      and p.outdoors and p.lat is not null and (p.weather_rain_mm is not null or p.weather_wind_kmh is not null)
      and l.start_time <> '' and l.on_date between ${day}::date and (${day}::date + 7)
      -- Only stops due a look come back, so a busy week never pushes later ones out of the batch
      and (l.weather is null or (l.weather->>'checkedAt')::timestamptz < now() - case when l.on_date = ${day}::date then interval '55 minutes' else interval '20 hours' end)
    order by l.on_date, l.start_time limit 200`)).rows as unknown as DueRow[]
  const out: string[] = []
  const s = receiptSettings()
  for (const r of rows) {
    if (!weatherDue(r.on_date, r.weather?.checkedAt ?? null, now)) continue
    let hours: WeatherHour[]
    try {
      hours = await forecastHours(Number(r.lat), Number(r.lng))
    }
    catch (err) {
      out.push(`${r.code} ${r.product_slug}: forecast failed (${String((err as Error).message).slice(0, 60)})`)
      continue
    }
    const lines = { rainMm: r.rain == null ? null : Number(r.rain), windKmh: r.wind }
    // On the day nothing is offered: a move can't be asked once it has started (D181)
    const askable = r.on_date > day && r.answerable && !r.move_asked_at
    const departures = askable ? await movableDepartures({ id: r.line_id, bookingId: r.booking_id, productId: r.product_id, onDate: r.on_date, units: r.units }, r.duration_minutes, r.notice_hours, now) : []
    const found = lineWeather({ hours, date: r.on_date, time: r.start_time.slice(0, 5), minutes: r.duration_minutes, lines, departures, checkedAt: now })
    if (!found) {
      out.push(`${r.code} ${r.product_slug}: no forecast yet`)
      continue
    }
    const w = { ...found, askable }
    await db.update(bookingLine).set({ weather: w }).where(eq(bookingLine.id, r.line_id))
    let told = ''
    // Told once: only a channel that failed is tried again on the next run (the ledger keeps the rest)
    const sent = Object.values(r.weather_told ?? {})
    if (w.over && !r.weather_kept_at && !r.move_asked_at && (!sent.length || sent.includes('failed'))) {
      told = `; ${await warnGuest(r, w, lines, s)}`
    }
    out.push(`${r.code} ${r.product_slug}: ${w.over ? 'over' : 'fine'}${w.better ? `, better ${w.better.time}` : ''}${told}`)
  }
  return out
}

const GOING_AHEAD = ['awaiting_partner', 'confirmed', 'balance_due', 'paid']

/**
 * The guest's answer to a warning (D181), for one stop (its product and day
 * of the trip): `keep` the time (no more suggestions for it), or ask the
 * partner once to `move` it to another departure that day. A move needs the
 * forecast over the line, a day not yet started, a supplier on the stop, no
 * move asked before, and a departure with room, the product's notice ahead
 * and clear of the booking's other stops. A partner with no login is asked
 * by staff, who record the answer (#536, D229).
 */
export async function guestWeatherChoice(b: { id: string, organizationId: string, code: string, status: string }, stop: { product: string, day: number }, choice: { keep: true } | { to: string }, now = new Date()) {
  if (!GOING_AHEAD.includes(b.status)) throw new BookingError(409, 'This booking isn\'t going ahead, so nothing can move.')
  const db = getAdminDB()
  const [l] = await db.select().from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), eq(bookingLine.productSlug, stop.product), eq(bookingLine.day, stop.day), isNull(bookingLine.stayOrderId))).limit(1)
  if (!l || l.status === 'cancelled' || l.status === 'declined') throw new BookingError(404, 'That stop isn\'t on this booking.')
  if ('keep' in choice) {
    await db.update(bookingLine).set({ weatherKeptAt: now }).where(eq(bookingLine.id, l.id))
    await logAuditEvent({ category: 'booking', action: 'booking.weather_kept', targetType: 'booking', targetId: b.code, details: JSON.stringify({ product: stop.product, day: stop.day }) })
    return { kept: true }
  }
  const [p] = await db.select({ outdoors: product.outdoors, minutes: product.durationMinutes, noticeHours: product.noticeHours }).from(product).where(eq(product.id, l.productId!)).limit(1)
  if (!p?.outdoors || !l.weather?.over) throw new BookingError(409, 'Moves are for outdoor stops whose forecast crosses the partner\'s line.')
  if (l.moveAskedAt) throw new BookingError(409, 'A move has already been asked for this stop. Ask us if you\'d like to change anything else.')
  // One change ask per stop at a time (#590, D261)
  const [open] = (await db.execute(sql`select 1 from weather_change c where ${changeCovers(sql`${l.id}::uuid`)} and c.status in ('asked', 'held') limit 1`)).rows
  if (open) throw new BookingError(409, 'A change is already asked for this stop. I\'ll show the answer here.')
  if (l.onDate <= today(now)) throw new BookingError(409, 'The day has started: ask us to change anything now.')
  if (!l.supplierOrganizationId) throw new BookingError(409, 'This one can\'t be moved here. Ask us and we\'ll arrange it.')
  if (choice.to === (l.startTime ?? '').slice(0, 5)) throw new BookingError(400, 'That is already its time.')
  const departures = await movableDepartures({ id: l.id, bookingId: l.bookingId, productId: l.productId!, onDate: l.onDate, units: l.units }, p.minutes, p.noticeHours, now)
  const d = departures.find(x => x.time === choice.to)
  if (!d) throw new BookingError(400, 'That isn\'t one of its departures that day.')
  if (!d.room) throw new BookingError(409, 'That departure is full, too soon, or clashes with another stop of your day.')
  const [asked] = await db.update(bookingLine).set({ moveTo: choice.to, moveAskedAt: now, moveNotifiedAt: null, moveAnswer: null, moveAnsweredAt: null })
    .where(and(eq(bookingLine.id, l.id), sql`${bookingLine.moveAskedAt} is null`)).returning({ id: bookingLine.id })
  if (!asked) throw new BookingError(409, 'A move has already been asked for this stop.')
  await logAuditEvent({ category: 'booking', action: 'booking.move_asked', targetType: 'booking', targetId: b.code, details: JSON.stringify({ product: stop.product, day: stop.day, from: (l.startTime ?? '').slice(0, 5), to: choice.to }) })
  return { asked: true, to: choice.to }
}

interface MoveRow { id: string, booking_id: string, label: string, on_date: string, start_time: string, move_to: string, code: string, partner_slug: string, asked: string, surprise: boolean }
/** A move ask on WhatsApp (#715): once for each time it is asked */
const moveTarget = (r: MoveRow) => ({ bookingId: r.booking_id, code: r.code, audience: 'partner' as const, kind: 'partner_move', subject: `${r.id}:${r.asked}`, lineId: r.id })
const moveWords = (r: MoveRow) => moveTemplate({ lineId: r.id, askedAt: Number(r.asked), label: r.label, day: shortDay(r.on_date), from: r.start_time.slice(0, 5), to: r.move_to, code: r.code, surprise: !!r.surprise, slug: r.partner_slug })

/**
 * Every minute: whoever answers a move is told once (D181). A partner with a
 * login, by email to its owners and admins and SMS to its business number;
 * otherwise, the host's owners and admins by email, to call the partner and
 * record the answer on the booking (#536, D229). Through the outbox. Each
 * message has its own row first, and one a stop or a refusal left out is
 * tried again for a day, then raised for a person (`sendOnce.ts`, #949, D398);
 * `move_notified_at` says nothing is left to try.
 */
export async function notifyPartnerMoves(): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select l.id, b.id as booking_id, l.label, l.on_date::text as on_date, l.start_time, l.move_to, l.product_slug, b.code, p.id as partner_id, p.slug as partner_slug, p.name as partner_name,
      floor(extract(epoch from l.move_asked_at))::bigint::text as asked,
      b.organization_id as host_id, h.slug as host_slug,
      (p.id <> b.organization_id and p.is_partner and exists (select 1 from member m where m.organization_id = p.id and m.role in ('owner', 'admin'))) as has_login,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from booking_line l join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id join organization h on h.id = b.organization_id
    where l.move_asked_at is not null and l.move_answer is null and l.move_notified_at is null
      and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid') and l.on_date > current_date
    order by l.move_asked_at limit 200`)).rows as unknown as PartnerMoveRow[]
  const s = receiptSettings()
  const told: string[] = []
  for (const r of rows) {
    const { email, tried } = r.has_login ? await emailPartnerOfMove(r, s) : await tellStaffOfMove(r, s)
    const result: Record<string, string> = tried ? { email: tried } : {}
    const [profile] = r.partner_id === r.host_id ? [] : await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, r.partner_id)).limit(1)
    // WhatsApp first while it is on, with Yes and No to tap (#715); a text when it is off or doesn't get there.
    // No login, but Yes and No in WhatsApp need none (as the ask, D301): no text in its place then, since its link would need one
    const phone = profile?.phone
      ? await phoneOnce(moveTarget(r), async () => r.has_login ? sendToPhone(moveTarget(r), profile.phone!, moveWords(r), partnerMoveNotice(r, s).sms) : { channel: 'whatsapp', ...await sendTemplate(moveTarget(r), profile.phone!, moveWords(r), null) })
      : null
    if (phone?.tried) {
      const [channel, ...outcome] = phone.tried.split(' ')
      result[channel!] = outcome.join(' ')
    }
    else if (!phone && r.has_login && tried) result.sms = 'no_address'
    if (Object.keys(result).length) {
      await logAuditEvent({ category: 'booking', action: 'partner.move_told', targetType: 'booking', targetId: r.code, status: Object.values(result).some(v => v === 'sent' || v === 'held') ? 'success' : 'failure', details: JSON.stringify({ product: r.product_slug, partner: r.partner_slug, ...(r.has_login ? {} : { staff: true }), ...result }) })
      told.push(`${r.code} ${r.product_slug}: ${Object.entries(result).map(([k, v]) => `${r.has_login || k !== 'email' ? '' : 'staff '}${k} ${v}`).join(', ')}`)
    }
    const sent = [email, ...(phone ? [phone] : [])]
    if (!sent.some(x => x.went) && sent.some(x => needsCall(x, r.on_date))) {
      if (!await raiseUntold(`move:${r.id}:${r.asked}`, r.code, `A guest asked to move ${r.label} from ${r.start_time.slice(0, 5)} to ${r.move_to} on ${shortDay(r.on_date)} because of the weather, and ${r.partner_name} couldn't be told: every message was refused. Call them, then record their yes or no on the booking's page.`)) continue
    }
    if (sent.some(x => x.state === 'waiting')) continue
    // Only for the ask these were about: one asked since has its own
    await db.execute(sql`update booking_line set move_notified_at = now() where id = ${r.id}::uuid and move_notified_at is null and floor(extract(epoch from move_asked_at))::bigint::text = ${r.asked}`)
  }
  return told
}

interface PartnerMoveRow extends MoveRow { product_slug: string, partner_id: string, partner_name: string, host_id: string, host_slug: string, has_login: boolean }

const partnerMoveNotice = (r: PartnerMoveRow, s: ReturnType<typeof receiptSettings>) =>
  moveNotice({ label: r.label, day: shortDay(r.on_date), from: r.start_time.slice(0, 5), to: r.move_to, code: r.code, link: `${s.base}/admin/${r.partner_slug}/partner`, brand: s.brand, surprise: !!r.surprise })

/** An organisation's owners and admins, in one order, so a repeat is the same message to Resend, which drops it by its key */
const ownersOf = async (orgId: string) => (await getAdminDB().select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId))
  .where(and(eq(member.organizationId, orgId), inArray(member.role, ['owner', 'admin']))).orderBy(asc(userTable.email))).map(e => e.email).filter(Boolean)

/** One email about a move, by `emailOnce()`: what came of it, and this run's try in words */
async function emailOfMove(r: PartnerMoveRow, s: ReturnType<typeof receiptSettings>, audience: 'partner' | 'staff', to: string[], msg: { subject: string, text: string }, key: string): Promise<{ email: Sent, tried: string | null }> {
  const email = await emailOnce({ bookingId: r.booking_id, code: r.code, audience, kind: 'move_ask', subject: `${r.id}:${r.asked}`, lineId: r.id }, async () => {
    if (!to.length) return 'no_address'
    if (s.missing.length) return 'not_configured'
    const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to, subject: msg.subject, text: msg.text }, { idempotencyKey: key })
    const outcome = emailOutcome(res)
    return outcome === 'failed' ? `failed: ${safeSubject(String(res.error!.message)).slice(0, 80)}` : outcome
  })
  return { email, tried: email.tried }
}

const emailPartnerOfMove = async (r: PartnerMoveRow, s: ReturnType<typeof receiptSettings>) =>
  emailOfMove(r, s, 'partner', await ownersOf(r.partner_id), partnerMoveNotice(r, s), `partner-move-${r.id}-${r.asked}`)

/** Staff's notice of a move no partner can answer here (#536, D229): the host's owners and admins by email (else D83's attention addresses) */
async function tellStaffOfMove(r: PartnerMoveRow, s: ReturnType<typeof receiptSettings>) {
  const msg = moveStaffNotice({ label: r.label, day: shortDay(r.on_date), from: r.start_time.slice(0, 5), to: r.move_to, code: r.code, supplier: r.partner_id === r.host_id ? null : r.partner_name, link: `${s.base}/admin/${r.host_slug}/bookings/${r.code}`, brand: s.brand, surprise: !!r.surprise })
  // The host's owners and admins run the booking; with none, the attention addresses (D83: NUXT_ATTENTION_EMAILS, else the super admins)
  const staff = await ownersOf(r.host_id)
  return emailOfMove(r, s, 'staff', staff.length ? staff : attentionRecipients(), msg, `staff-move-${r.id}-${r.asked}`)
}

/** A booked group's plan is drawn from its booking (#753): when a stop moves, its pages that are open look again */
export const groupLooksAgain = (tx: Pick<ReturnType<typeof getAdminDB>, 'execute'>, bookingId: string) =>
  tx.execute(sql`update group_plan g set version = g.version + 1 from booking b where b.id = ${bookingId}::uuid and g.id = b.group_plan_id`)

/**
 * The answer to a move (D181), before the day: the partner's own on their
 * Home, or the one staff record for it on the booking (#536, D229; any
 * partner, as staff record asks, D80). Under the booking's lock first (as the
 * partner's no, the timeout sweep and Change the date take it), then the line
 * and the slots in id order. Yes moves the stop's places to the new
 * departure, refused if it filled up meanwhile; no leaves everything as it
 * was. Either way the forecast is looked at again, and the guest is told by
 * the minute job (`tellMoveAnswers()`).
 */
export async function answerMove(lineId: string, who: { partnerId: string } | { hostId: string }, answer: 'yes' | 'no', by: { userId?: string, /** The partner's tap in WhatsApp (#715), and the ask its message was about */ via?: 'whatsapp', askedAt?: number }, now = new Date()) {
  const db = getAdminDB()
  const mine = 'partnerId' in who ? eq(bookingLine.supplierOrganizationId, who.partnerId) : eq(bookingLine.organizationId, who.hostId)
  const [found] = await db.select({ bookingId: bookingLine.bookingId }).from(bookingLine).where(and(eq(bookingLine.id, lineId), mine)).limit(1)
  if (!found) throw new BookingError(404, 'Not one of your stops.')
  const result = await db.transaction(async (tx) => {
    const [b] = await tx.select({ code: booking.code, status: booking.status }).from(booking).where(eq(booking.id, found.bookingId)).for('update')
    const [l] = await tx.select().from(bookingLine).where(and(eq(bookingLine.id, lineId), mine)).for('update')
    if (!b || !l) throw new BookingError(404, 'Not one of your stops.')
    if (!l.moveAskedAt || l.moveAnswer || !l.moveTo) throw new BookingError(409, 'There is no move waiting for an answer on this stop.')
    if (by.askedAt != null && Math.floor(l.moveAskedAt.getTime() / 1000) !== by.askedAt) throw new BookingError(409, 'That was an earlier ask, which has ended.')
    if (!GOING_AHEAD.includes(b.status)) throw new BookingError(409, 'This booking isn\'t going ahead.')
    if (l.onDate <= today(now)) throw new BookingError(409, 'partnerId' in who ? 'The day has started, so this move can\'t be answered here. Call 82Brands.' : 'The day has started, so this move can\'t be recorded. Change the stop with the guest.')
    if (answer === 'yes') {
      const old = (await tx.execute(sql`select h.id, h.slot_id, h.quantity from hold h where h.booking_line_id = ${l.id}::uuid and h.status = 'converted'`)).rows as Array<{ id: string, slot_id: string, quantity: number }>
      const [to] = (await tx.execute(sql`select id from slot where product_id = ${l.productId}::uuid and on_date = ${l.onDate}::date and start_time = ${l.moveTo} limit 1`)).rows as Array<{ id: string }>
      if (!to) throw new BookingError(409, 'That departure isn\'t running any more.')
      const ids = [...new Set([to.id, ...old.map(h => h.slot_id)])].sort()
      await tx.execute(sql`select id from slot where id in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)}) order by id for update`)
      const quantity = old.reduce((n, h) => n + h.quantity, 0) || l.units || 1
      const [room] = (await tx.execute(sql`
        select s.closed, s.capacity - s.booked - coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'active' and h.expires_at > now()), 0)::int as free
        from slot s where s.id = ${to.id}::uuid`)).rows as Array<{ closed: boolean, free: number }>
      if (!room || room.closed || room.free < quantity) throw new BookingError(409, 'That departure is full now, so the stop can\'t move.')
      for (const h of old) {
        await tx.execute(sql`update slot set booked = greatest(0, booked - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
        await tx.update(hold).set({ status: 'released' }).where(eq(hold.id, h.id))
      }
      if (old.length) {
        await tx.insert(hold).values({ organizationId: l.organizationId, bookingId: l.bookingId, bookingLineId: l.id, slotId: to.id, quantity, expiresAt: new Date(), status: 'converted' })
        await tx.execute(sql`update slot set booked = booked + ${quantity}, updated_at = now() where id = ${to.id}::uuid`)
      }
    }
    await tx.update(bookingLine).set({
      moveAnswer: answer,
      moveAnsweredAt: now,
      moveAnswerTold: null,
      ...(answer === 'yes' ? { startTime: l.moveTo, weather: null, weatherTold: null, weatherKeptAt: null } : {})
    }).where(eq(bookingLine.id, l.id))
    // The group's open pages look again: their plan lists the stop at its new time (#753)
    if (answer === 'yes') await groupLooksAgain(tx, found.bookingId)
    return { code: b.code, product: l.productSlug, from: (l.startTime ?? '').slice(0, 5), to: l.moveTo }
  })
  await logAuditEvent({ userId: by.userId, category: 'booking', action: `booking.move_${answer === 'yes' ? 'accepted' : 'declined'}`, targetType: 'booking', targetId: result.code, details: JSON.stringify({ product: result.product, from: result.from, to: result.to, by: 'partnerId' in who ? 'partner' : 'staff', ...(by.via ? { through: by.via } : {}) }) })
  return result
}

/** Partner screens: moves waiting for this partner's answer, before their day; a surprise says so (D180) */
export async function partnerMoves(partnerId: string) {
  return (await getAdminDB().execute(sql`
    select l.id as "lineId", b.code, l.label, l.on_date::text as "onDate", l.start_time as "startTime", l.move_to as "moveTo", l.move_asked_at as "askedAt",
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from booking_line l join booking b on b.id = l.booking_id
    where l.supplier_organization_id = ${partnerId}::uuid and b.organization_id <> ${partnerId}::uuid
      and l.move_asked_at is not null and l.move_answer is null and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid')
      and l.on_date > current_date
    order by l.on_date, l.start_time`)).rows as Array<{ lineId: string, code: string, label: string, onDate: string, startTime: string, moveTo: string, askedAt: string, surprise: boolean }>
}

/**
 * Every minute: the guest is told once, by text and email, when the move they
 * asked for is answered (#536, D229), each channel claimed on
 * `move_answer_told`, where WhatsApp is noted once it has it (#817, D349);
 * only a channel that failed is tried again (one that
 * can't be sent, such as SMS outside Ghana, isn't, every minute), and one
 * WhatsApp still owes, every 10 minutes (`whatsappOwes()`, #831, D362). Answers
 * from the last two days, before the stop's day has passed, on a booking
 * still going ahead; one log line per stop, no contacts.
 */
export async function tellMoveAnswers(): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select l.id, l.label, l.on_date::text as on_date, l.start_time, l.move_to, l.move_answer, l.product_slug, l.move_answer_told, extract(epoch from l.move_asked_at)::bigint::text as asked,
      b.id as booking_id, b.code, b.contact_email, b.contact_phone, b.on_date::text as booking_date
    from booking_line l join booking b on b.id = l.booking_id
    where l.move_answer is not null and l.move_answered_at > now() - interval '2 days' and l.on_date >= current_date
      and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid')
      and (l.move_answer_told is null or ${dueAgain('weather_move_answer', sql`l.id::text || ':' || extract(epoch from l.move_asked_at)::bigint::text`, sql`l.move_answer_told`)})
    order by l.move_answered_at limit 50`)).rows as Array<{ id: string, label: string, on_date: string, start_time: string, move_to: string, move_answer: 'yes' | 'no', product_slug: string, move_answer_told: Record<string, string> | null, asked: string, booking_id: string, code: string, contact_email: string | null, contact_phone: string | null, booking_date: string }>
  const s = receiptSettings()
  const out: string[] = []
  for (const r of rows) {
    if (r.move_answer_told && !await takeAgain('weather_move_answer', `${r.id}:${r.asked}`, Object.values(r.move_answer_told).includes('failed'))) continue
    // After a yes the line's start is already the new departure, so a yes names only that
    const bookingLink = `${s.base}/booking/${r.code}?token=${encodeURIComponent(bookingToken(r.booking_id, r.booking_date, await linkKeep()))}`
    const msg = moveAnswerMessage({
      label: r.label,
      day: shortDay(r.on_date),
      from: r.start_time.slice(0, 5),
      to: r.move_to,
      answer: r.move_answer,
      link: bookingLink,
      brand: s.brand
    })
    const smsMissing = s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
    const { summary } = await notifyGuest({
      kind: 'weather_move_answer',
      subject: `${r.id}:${r.asked}`,
      booking: { id: r.booking_id, code: r.code, contactEmail: r.contact_email, contactPhone: r.contact_phone },
      payer: { isOrganiser: true, email: null, phone: null },
      ledger: lineLedger(r.id, { date: r.on_date, time: r.start_time }, 'move_answer_told', ['failed']),
      content: {
        email: () => s.missing.length ? { missing: s.missing } : { subject: msg.subject, text: msg.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `move-answer-${r.id}-${r.asked}` },
        sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(msg.sms), label: `Move for ${r.code}` },
        whatsapp: () => weatherWhatsApp(r.code, msg.sms, s.brand, bookingLink)
      }
    }).catch((err: Error) => ({ summary: `answer message failed: ${String(err.message).slice(0, 60)}` }))
    out.push(`${r.code} ${r.product_slug}: ${r.move_answer}; ${summary}`)
  }
  return out
}
