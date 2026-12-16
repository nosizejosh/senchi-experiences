/**
 * Weather-aware plans (#135, D181). Forecasts from MET Norway's
 * Locationforecast for each outdoor stop of a booked trip in the next 7 days
 * (once a day, every hour on the day); a warning to the guest once per stop
 * when the forecast crosses the partner's lines; the guest asks for another
 * departure that day, and the partner says yes or no. Nothing moves without
 * the partner's yes. Off until NUXT_WEATHER_USER_AGENT is set: MET Norway's
 * terms need an identifying User-Agent with a contact.
 */
import { and, eq, inArray, sql } from 'drizzle-orm'
import { booking, bookingLine, hold, member, partnerProfile, product, scheduleException, scheduleRule, slot, user as userTable } from '~~/server/database/schema'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { safeSubject } from '~~/server/utils/outbox'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { notifyGuest, type Ledger } from '~~/server/utils/notify'
import { receiptSettings } from '../../shared/utils/receipt'
import { shortDay } from '../../shared/utils/partnerPortal'
import { lineWeather, moveNotice, parseMetCompact, weatherClashes, weatherDue, weatherWarning, weatherWords, type WeatherHour } from '../../shared/utils/weather'
import { bookingToken } from './bookingLink'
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

/** A product's slots for one day, made from its schedule where the nightly sync hasn't yet (as submit does) */
async function ensureSlots(productId: string, onDate: string) {
  const db = getAdminDB()
  const [p] = await db.select({ organizationId: product.organizationId }).from(product).where(eq(product.id, productId)).limit(1)
  if (!p) return
  const rules = await db.select().from(scheduleRule).where(eq(scheduleRule.productId, productId))
  const exceptions = await db.select().from(scheduleException).where(and(eq(scheduleException.productId, productId), eq(scheduleException.onDate, onDate)))
  const made = slotsFor(rules, exceptions, onDate, 1)
  if (made.length) await db.insert(slot).values(made.map(m => ({ organizationId: p.organizationId, productId, ...m }))).onConflictDoNothing({ target: [slot.productId, slot.onDate, slot.startTime] })
}

/** The departures of a product on a day, each with whether `quantity` more fit (the line's own places count as its) */
export async function departuresWithRoom(productId: string, onDate: string, quantity: number, ownLineId: string): Promise<Array<{ time: string, room: boolean }>> {
  await ensureSlots(productId, onDate)
  const rows = (await getAdminDB().execute(sql`
    select s.start_time, s.closed, s.capacity, s.booked,
      coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'active' and h.expires_at > now()), 0)::int as held_live,
      coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'converted' and h.booking_line_id = ${ownLineId}::uuid), 0)::int as own
    from slot s where s.product_id = ${productId}::uuid and s.on_date = ${onDate}::date and s.start_time <> ''
    order by s.start_time`)).rows as Array<{ start_time: string, closed: boolean, capacity: number, booked: number, held_live: number, own: number }>
  return rows.map(r => ({ time: r.start_time.slice(0, 5), room: !r.closed && r.capacity - (r.booked - r.own) - r.held_live >= quantity }))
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

/** Someone can answer a move on this stop: a partner (not the host itself) with an owner or admin who can sign in (D168) */
async function partnerCanAnswer(supplierId: string | null, hostId: string): Promise<boolean> {
  if (!supplierId || supplierId === hostId) return false
  const [r] = (await getAdminDB().execute(sql`
    select exists (select 1 from organization o join member m on m.organization_id = o.id where o.id = ${supplierId}::uuid and o.is_partner and m.role in ('owner', 'admin')) as ok`)).rows as Array<{ ok: boolean }>
  return !!r?.ok
}

/** How many places a line takes (its converted holds), else its units, else 1 */
async function lineQuantity(lineId: string, units: number | null): Promise<number> {
  const [r] = (await getAdminDB().execute(sql`select coalesce(max(quantity), 0)::int as q from hold where booking_line_id = ${lineId}::uuid and status = 'converted'`)).rows as Array<{ q: number }>
  return r?.q || units || 1
}

/** The guest's warning, once per channel, recorded on the line (weather_told) */
function lineLedger(lineId: string): Ledger {
  const db = getAdminDB()
  return {
    async claim(channel) {
      const got = (await db.execute(sql`
        update booking_line set weather_told = coalesce(weather_told, '{}'::jsonb) || jsonb_build_object(${channel}::text, 'sending')
        where id = ${lineId}::uuid and (weather_told is null or weather_told->>${channel}::text is null or weather_told->>${channel}::text in ('failed', 'not_configured'))
        returning id`)).rows[0]
      if (got) return { claimed: true }
      const [now] = (await db.execute(sql`select weather_told->>${channel}::text as s from booking_line where id = ${lineId}::uuid`)).rows as Array<{ s: string | null }>
      return { claimed: false, status: now?.s ?? 'sending' }
    },
    async mark(channel, status) {
      await db.execute(sql`update booking_line set weather_told = coalesce(weather_told, '{}'::jsonb) || jsonb_build_object(${channel}::text, ${status}::text) where id = ${lineId}::uuid`)
    }
  }
}

/**
 * The hourly job: every outdoor stop with a place and a line set, on a
 * booking that is going ahead, within 7 days, due a look. Saves the forecast
 * on the line; when it crosses a line and the guest hasn't kept the time or
 * asked to move, warns the guest once. On the day, and for a stop nobody can
 * answer a move on, the warning offers no move ("ask us"). A place whose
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
      (l.supplier_organization_id <> b.organization_id and exists (select 1 from organization o join member m on m.organization_id = o.id where o.id = l.supplier_organization_id and o.is_partner and m.role in ('owner', 'admin'))) as answerable
    from booking_line l join booking b on b.id = l.booking_id join product p on p.id = l.product_id
    where b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid') and l.status not in ('cancelled', 'declined')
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
      const msg = weatherWarning({
        label: r.label,
        day: shortDay(r.on_date),
        time: r.start_time.slice(0, 5),
        words: weatherWords(w, lines),
        better: w.better?.time ?? null,
        askable,
        link: `${s.base}/booking/${r.code}?token=${encodeURIComponent(bookingToken(r.booking_id, r.booking_date))}`,
        appName: s.appName || 'Senchi Experiences'
      })
      const smsMissing = s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
      const { summary } = await notifyGuest({
        kind: 'weather_alert',
        booking: { id: r.booking_id, code: r.code, contactEmail: r.contact_email, contactPhone: r.contact_phone },
        payer: { isOrganiser: true, email: null, phone: null },
        ledger: lineLedger(r.line_id),
        content: {
          email: () => s.missing.length ? { missing: s.missing } : { subject: msg.subject, text: msg.text, from: `${s.appName} <${s.from}>`, idempotencyKey: `weather-${r.line_id}` },
          sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(msg.sms), label: `Weather for ${r.code}` }
        }
      }).catch((err: Error) => ({ summary: `warning failed: ${String(err.message).slice(0, 60)}` }))
      told = `; ${summary}`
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
 * forecast over the line, a day not yet started, a partner who can answer,
 * no move asked before, and a departure with room, the product's notice
 * ahead and clear of the booking's other stops.
 */
export async function guestWeatherChoice(b: { id: string, organizationId: string, code: string, status: string }, stop: { product: string, day: number }, choice: { keep: true } | { to: string }, now = new Date()) {
  if (!GOING_AHEAD.includes(b.status)) throw new BookingError(409, 'This booking isn\'t going ahead, so nothing can move.')
  const db = getAdminDB()
  const [l] = await db.select().from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), eq(bookingLine.productSlug, stop.product), eq(bookingLine.day, stop.day))).limit(1)
  if (!l || l.status === 'cancelled' || l.status === 'declined') throw new BookingError(404, 'That stop isn\'t on this booking.')
  if ('keep' in choice) {
    await db.update(bookingLine).set({ weatherKeptAt: now }).where(eq(bookingLine.id, l.id))
    await logAuditEvent({ category: 'booking', action: 'booking.weather_kept', targetType: 'booking', targetId: b.code, details: JSON.stringify({ product: stop.product, day: stop.day }) })
    return { kept: true }
  }
  const [p] = await db.select({ outdoors: product.outdoors, minutes: product.durationMinutes, noticeHours: product.noticeHours }).from(product).where(eq(product.id, l.productId!)).limit(1)
  if (!p?.outdoors || !l.weather?.over) throw new BookingError(409, 'Moves are for outdoor stops whose forecast crosses the partner\'s line.')
  if (l.moveAskedAt) throw new BookingError(409, 'A move has already been asked for this stop. Ask us if you\'d like to change anything else.')
  if (l.onDate <= today(now)) throw new BookingError(409, 'The day has started: ask us to change anything now.')
  if (!(await partnerCanAnswer(l.supplierOrganizationId, b.organizationId))) throw new BookingError(409, 'This one can\'t be moved here. Ask us and we\'ll arrange it with the partner.')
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

/** Every minute: partners told once about moves asked of them (D181), by email to owners and admins and SMS to their business number, through the outbox */
export async function notifyPartnerMoves(): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select l.id, l.label, l.on_date::text as on_date, l.start_time, l.move_to, l.product_slug, b.code, p.id as partner_id, p.slug as partner_slug,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from booking_line l join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id
    where l.move_asked_at is not null and l.move_answer is null and l.move_notified_at is null
      and l.supplier_organization_id <> b.organization_id and p.is_partner
      and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid') and l.on_date > current_date
    order by l.move_asked_at limit 50`)).rows as Array<{ id: string, label: string, on_date: string, start_time: string, move_to: string, product_slug: string, code: string, partner_id: string, partner_slug: string, surprise: boolean }>
  const s = receiptSettings()
  const told: string[] = []
  for (const r of rows) {
    const [claimed] = (await db.execute(sql`update booking_line set move_notified_at = now() where id = ${r.id}::uuid and move_notified_at is null returning id`)).rows
    if (!claimed) continue
    const msg = moveNotice({ label: r.label, day: shortDay(r.on_date), from: r.start_time.slice(0, 5), to: r.move_to, code: r.code, link: `${s.base}/admin/${r.partner_slug}/partner`, appName: s.appName || 'Senchi Experiences', surprise: !!r.surprise })
    const result: Record<string, string> = {}
    const emails = (await db.select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId))
      .where(and(eq(member.organizationId, r.partner_id), inArray(member.role, ['owner', 'admin'])))).map(e => e.email).filter(Boolean)
    if (!emails.length) result.email = 'no_address'
    else if (s.missing.length) result.email = 'not_configured'
    else {
      const res = await resendInstance.emails.send({ from: `${s.appName} <${s.from}>`, to: emails, subject: msg.subject, text: msg.text }, { idempotencyKey: `partner-move-${r.id}` })
        .catch((err: Error) => ({ data: null, error: { name: 'thrown', message: err.message } }))
      result.email = res.error ? ((res.error as { name?: string }).name === 'missing_api_key' ? 'not_configured' : `failed: ${safeSubject(String(res.error.message)).slice(0, 80)}`) : res.data?.id === 'outbox' ? 'held' : 'sent'
    }
    const [profile] = await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, r.partner_id)).limit(1)
    if (!profile?.phone) result.sms = 'no_address'
    else {
      const sms = await sendSms(profile.phone, gsmText(msg.sms), `Move for ${r.code}`)
      result.sms = sms.status === 'unclear' ? 'sent' : sms.status
    }
    await logAuditEvent({ category: 'booking', action: 'partner.move_told', targetType: 'booking', targetId: r.code, status: Object.values(result).some(v => v === 'sent' || v === 'held') ? 'success' : 'failure', details: JSON.stringify({ product: r.product_slug, partner: r.partner_slug, ...result }) })
    told.push(`${r.code} ${r.product_slug}: ${Object.entries(result).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  }
  return told
}

/**
 * The partner's answer to a move (D181), before the day. Under the
 * booking's lock first (as the partner's no, the timeout sweep and Change
 * the date take it), then the line and the slots in id order. Yes moves the
 * stop's places to the new departure, refused if it filled up meanwhile; no
 * leaves everything as it was. Either way the forecast is looked at again.
 */
export async function answerMove(lineId: string, partnerId: string, answer: 'yes' | 'no', by: { userId: string }, now = new Date()) {
  const db = getAdminDB()
  const [found] = await db.select({ bookingId: bookingLine.bookingId }).from(bookingLine).where(and(eq(bookingLine.id, lineId), eq(bookingLine.supplierOrganizationId, partnerId))).limit(1)
  if (!found) throw new BookingError(404, 'Not one of your stops.')
  const result = await db.transaction(async (tx) => {
    const [b] = await tx.select({ code: booking.code, status: booking.status }).from(booking).where(eq(booking.id, found.bookingId)).for('update')
    const [l] = await tx.select().from(bookingLine).where(and(eq(bookingLine.id, lineId), eq(bookingLine.supplierOrganizationId, partnerId))).for('update')
    if (!b || !l) throw new BookingError(404, 'Not one of your stops.')
    if (!l.moveAskedAt || l.moveAnswer || !l.moveTo) throw new BookingError(409, 'There is no move waiting for an answer on this stop.')
    if (!GOING_AHEAD.includes(b.status)) throw new BookingError(409, 'This booking isn\'t going ahead.')
    if (l.onDate <= today(now)) throw new BookingError(409, 'The day has started, so this move can\'t be answered here. Call 82Brands.')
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
      ...(answer === 'yes' ? { startTime: l.moveTo, weather: null, weatherTold: null, weatherKeptAt: null } : {})
    }).where(eq(bookingLine.id, l.id))
    return { code: b.code, product: l.productSlug, from: (l.startTime ?? '').slice(0, 5), to: l.moveTo }
  })
  await logAuditEvent({ userId: by.userId, category: 'booking', action: `booking.move_${answer === 'yes' ? 'accepted' : 'declined'}`, targetType: 'booking', targetId: result.code, details: JSON.stringify({ product: result.product, from: result.from, to: result.to, by: 'partner' }) })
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
