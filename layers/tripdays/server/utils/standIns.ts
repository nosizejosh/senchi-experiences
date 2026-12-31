import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { units } from '../../../catalogue/shared/utils/quote'
import { departuresWithRoom } from '../../../booking/server/utils/weatherPlans'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { minutesOf, type DayStop } from './dayStops'

/**
 * Who could stand in for a stop that falls through (#1112, #1113): the same
 * host's, the same kind, on sale, tried in person, run by somebody else, with
 * room that day for as many. The nearest departure to the stop's own time
 * first. Nothing is held or booked: a person rings and decides.
 */
export interface StandIn { productId: string, product: string, name: string, partner: string, phone: string | null, time: string | null, testedOn: string, pricePesewas: number | null }

/** One with no start times: a day pass, a driver for the day. `departuresWithRoom()` has just made the day's places */
async function openAllDay(productId: string, day: string, places: number): Promise<boolean> {
  const [r] = (await getAdminDB().execute(sql`
    select s.capacity - s.booked - coalesce((select sum(h.quantity) from hold h where h.slot_id = s.id and h.status = 'active' and h.expires_at > now()), 0) >= ${places} as room
    from slot s where s.product_id = ${productId}::uuid and s.on_date = ${day}::date and s.start_time = '' and not s.closed`)).rows as Array<{ room: boolean }>
  return !!r?.room
}

export async function standInsFor(s: DayStop, now = new Date()): Promise<StandIn[]> {
  if (!s.productId) return []
  const { standIns } = await rulesNow(TRIP_DAY_RULES)
  const db = getAdminDB()
  const [mine] = (await db.execute(sql`select p.kind, l.guests, b.guests as group_guests from product p join booking_line l on l.product_id = p.id join booking b on b.id = l.booking_id where l.id = ${s.lineId}::uuid`)).rows as Array<{ kind: string, guests: number | null, group_guests: number }>
  if (!mine) return []
  const people = mine.guests ?? mine.group_guests
  const rows = (await db.execute(sql`
    select p.id, p.slug, p.name, p.tested_on::text as tested_on, p.price_basis, p.min_guests, p.max_guests, p.guest_price_pesewas as price, p.notice_hours, o.name as partner, pp.whatsapp_contact as phone
    from product p join organization o on o.id = p.supplier_organization_id left join partner_profile pp on pp.organization_id = o.id and o.id <> p.organization_id
    where p.organization_id = ${s.hostId}::uuid and p.kind = ${mine.kind} and p.status = 'published' and p.tested_on is not null and p.in_stay <> 'only'
      and p.id <> ${s.productId}::uuid and p.supplier_organization_id <> ${s.runById}::uuid
    order by p.name limit 60`)).rows as Array<{ id: string, slug: string, name: string, tested_on: string, price_basis: 'per_person' | 'group' | 'car' | 'night', min_guests: number, max_guests: number | null, price: number | null, notice_hours: number, partner: string, phone: string | null }>
  const at = minutesOf(s.startTime)
  const out: Array<StandIn & { apart: number }> = []
  for (const p of rows) {
    // As many as the quote engine would book for this group
    const places = units({ priceBasis: p.price_basis, minGuests: p.min_guests, maxGuests: p.max_guests }, people, 1).units
    if (places == null) continue
    const free = (await departuresWithRoom(p.id, s.onDate, places, s.lineId)).filter(d => d.room && Date.parse(`${s.onDate}T${d.time}:00Z`) > now.getTime())
    if (!free.length) {
      if (await openAllDay(p.id, s.onDate, places)) out.push({ productId: p.id, product: p.slug, name: p.name, partner: p.partner, phone: p.phone, time: null, testedOn: p.tested_on, pricePesewas: p.price, apart: 0 })
      continue
    }
    const apart = (time: string) => at == null ? 0 : Math.abs(minutesOf(time)! - at)
    const best = free.reduce((a, b) => apart(b.time) < apart(a.time) ? b : a)
    out.push({ productId: p.id, product: p.slug, name: p.name, partner: p.partner, phone: p.phone, time: best.time, testedOn: p.tested_on, pricePesewas: p.price, apart: apart(best.time) })
  }
  return out.sort((a, b) => a.apart - b.apart || a.name.localeCompare(b.name)).slice(0, standIns).map(({ apart: _, ...x }) => x)
}
