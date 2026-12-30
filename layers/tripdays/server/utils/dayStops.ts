import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { liveStops } from '../../../booking/server/utils/liveTrip'

/** One stop as trip days need it (#1112): who runs it and where it stands. The guest's own details stay on the booking */
export interface DayStop {
  lineId: string, bookingId: string, code: string, bookingStatus: string, forgotten: boolean, surprise: boolean
  label: string, onDate: string, startTime: string, units: number | null, unitLabel: string | null, status: string, dueAt: string | null, /** When its partner was first asked */ askedAt: string | null, transfer: boolean, productId: string | null
  /** A stay's last day, checking out; null for anything else. Its `onDate` is only the day it began */ until: string | null
  hostId: string, hostSlug: string
  /** Who runs it: the partner, or the host itself */
  runById: string, runBy: string, runBySlug: string, own: boolean, phone: string | null, hasLogin: boolean
}
interface Row { id: string, booking_id: string, code: string, booking_status: string, forgotten: boolean, surprise: boolean, label: string, on_date: string, start_time: string | null, units: number | null, unit_label: string | null, status: string, due_at: string | Date | null, asked_at: string | Date | null, kind: string | null, product_id: string | null, until: string | null, host_id: string, host_slug: string, run_id: string, run_name: string, run_slug: string, phone: string | null, has_login: boolean }

/** A booking that is going ahead */
export const GOING_AHEAD = sql`b.status in ('confirmed', 'balance_due', 'paid')`
/** A stay that began by `to` and is not over before `from`: its line has only its first day, and somebody can be ill on any of them (#1113) */
export const STAYING = (from: string, to = from) => sql`(p.kind = 'stay_night' and l.on_date <= ${to}::date and b.on_date + coalesce(b.nights, 0) >= ${from}::date)`
/** A stop that is on it */
export const ON_IT = sql`l.status in ('held', 'quoted', 'accepted')`
/** A stop a partner still has to answer, on a booking that waits for it. The same as R26's measure counts */
export const TO_ANSWER = sql`l.status = 'requested' and b.status = 'awaiting_partner' and l.supplier_organization_id is not null and l.supplier_organization_id <> l.organization_id`

export async function dayStops(where: SQL): Promise<DayStop[]> {
  const rows = (await getAdminDB().execute(sql`
    select l.id, l.booking_id, b.code, b.status as booking_status, b.forgotten_at is not null as forgotten, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, l.status, l.partner_due_at as due_at, l.partner_notified_at as asked_at, p.kind, l.product_id, case when p.kind = 'stay_night' then (b.on_date + coalesce(b.nights, 0))::text end as until,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise,
      h.id as host_id, h.slug as host_slug, o.id as run_id, o.name as run_name, o.slug as run_slug, pp.whatsapp_contact as phone,
      exists (select 1 from member m where m.organization_id = o.id and m.role in ('owner', 'admin')) as has_login
    from booking_line l join booking b on b.id = l.booking_id join organization h on h.id = l.organization_id
      join organization o on o.id = coalesce(l.supplier_organization_id, l.organization_id)
      left join product p on p.id = l.product_id left join partner_profile pp on pp.organization_id = o.id and o.id <> h.id
    where l.stay_order_id is null and ${where}
    order by l.on_date, nullif(l.start_time, ''), b.code, l.sort_order`)).rows as unknown as Row[]
  return rows.map(r => ({
    lineId: r.id, bookingId: r.booking_id, code: r.code, bookingStatus: r.booking_status, forgotten: r.forgotten, surprise: r.surprise,
    label: r.label, onDate: r.on_date, startTime: (r.start_time ?? '').slice(0, 5), units: r.units, unitLabel: r.unit_label, status: r.status, dueAt: r.due_at ? new Date(r.due_at).toISOString() : null, askedAt: r.asked_at ? new Date(r.asked_at).toISOString() : null, transfer: r.kind === 'transfer', productId: r.product_id, until: r.until,
    hostId: r.host_id, hostSlug: r.host_slug, runById: r.run_id, runBy: r.run_name, runBySlug: r.run_slug, own: r.run_id === r.host_id, phone: r.phone, hasLogin: r.has_login
  }))
}
export const dayStop = async (lineId: string): Promise<DayStop | null> => (await dayStops(sql`l.id = ${lineId}::uuid`))[0] ?? null

/** Still asked, and there is time left to say yes: after its deadline the no is the booking layer's own (D80) */
export const waitsForAnswer = (s: DayStop, now = new Date()) => s.status === 'requested' && s.bookingStatus === 'awaiting_partner' && !s.own && !!s.dueAt && Date.parse(s.dueAt) > now.getTime()
/** A pick-up that is going ahead */
export const isPickup = (s: DayStop) => s.transfer && !s.forgotten && ['confirmed', 'balance_due', 'paid'].includes(s.bookingStatus) && ['held', 'quoted', 'accepted'].includes(s.status)

/** When each stop starts and where, as the guest's own plan has it */
export async function plannedTimes(stops: DayStop[]): Promise<Map<string, { date: string, time: string, place: string | null }>> {
  const out = new Map<string, { date: string, time: string, place: string | null }>()
  const ids = [...new Set(stops.map(s => s.bookingId))]
  if (!ids.length) return out
  const rows = (await getAdminDB().execute(sql`select id, on_date::text as on_date, nights, organization_id from booking where id in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)})`)).rows as Array<{ id: string, on_date: string, nights: number | null, organization_id: string }>
  for (const b of rows) for (const s of await liveStops({ id: b.id, onDate: b.on_date, nights: b.nights, organizationId: b.organization_id })) out.set(s.lineId, { date: s.date, time: s.time, place: s.place })
  return out
}

/** "at 09:00, Kotoka Terminal 3" */
export const pickupWords = (at: { time: string, place: string | null } | undefined): string => at?.time ? `at ${at.time}${at.place ? `, ${at.place}` : ''}` : 'as on your plan'
/** The stop with the time the guest's plan has, for one with no departure of its own */
export async function withItsTime(s: DayStop): Promise<DayStop> {
  return s.startTime ? s : { ...s, startTime: (await plannedTimes([s])).get(s.lineId)?.time ?? '' }
}
export const accraDay = (now = new Date()) => now.toISOString().slice(0, 10)
export const accraMinute = (now = new Date()) => now.getUTCHours() * 60 + now.getUTCMinutes()
export const minutesOf = (hhmm: string) => /^\d\d:\d\d/.test(hhmm) ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null
