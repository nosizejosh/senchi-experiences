import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { channelFeed, organization, product, scheduleException, scheduleRule, stayClash } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { HORIZON_DAYS } from '../../shared/utils/channels'
import { joinNights, stayRows, type StayCalendarSpan, type StayNightState } from '../../shared/utils/stayCalendar'
import { takenOn } from '../../shared/utils/staySpace'
import { readChannelNights } from './channelNights'
import { readStaySpace } from './staySpace'

/**
 * Every stay a host sells, night by night, whoever sold it (#145, D324):
 * bookings here, guests paying now, each channel's nights, dates not on sale
 * and rooms taken by one sharing their space, from the same tables that
 * decide what a guest can book. Our own nights coming back from a channel
 * are left out, and so are dates closed by hand there when the host chose
 * not to count them. A guest's name, never their phone or email.
 */
export async function readStayCalendar(organizationId: string, from: string, days: number) {
  const db = getAdminDB()
  const last = addDaysIso(from, days - 1)
  const all = await db.select({ id: product.id, slug: product.slug, name: product.name, status: product.status, whole: product.partOfProductId, supplierId: product.supplierOrganizationId, supplier: organization.name }).from(product)
    .innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(and(eq(product.organizationId, organizationId), eq(product.priceBasis, 'night'))).orderBy(product.name)
  if (!all.length) return { from, days, stays: [], clashes: [], channels: [] }
  const ids = all.map(p => p.id)
  const list = sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)
  // Every night of a booking that touches the window, so one that starts before or goes on after says its own dates
  const held = (await db.execute(sql`
    select s.product_id, s.on_date::text as on_date, b.code, b.contact_name, h.status, sum(h.quantity)::int as rooms
    from hold h join slot s on s.id = h.slot_id join booking b on b.id = h.booking_id
    where s.product_id in (${list}) and (h.status = 'converted' or (h.status = 'active' and h.expires_at > now()))
      and h.booking_id in (select x.booking_id from hold x join slot y on y.id = x.slot_id where y.product_id in (${list}) and y.on_date between ${from}::date and ${last}::date)
    group by s.product_id, s.on_date, b.code, b.contact_name, h.status`)).rows as Array<{ product_id: string, on_date: string, code: string, contact_name: string, status: string, rooms: number }>
  const [nights, rules, exceptions, space, feeds, clashes] = await Promise.all([
    readChannelNights(db, ids, addDaysIso(from, -HORIZON_DAYS), addDaysIso(last, HORIZON_DAYS)),
    db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
    db.select().from(scheduleException).where(inArray(scheduleException.productId, ids)),
    readStaySpace(db, ids, from, last),
    db.select({ id: channelFeed.id, productId: channelFeed.productId, name: channelFeed.name, lastReadAt: channelFeed.lastReadAt, lastError: channelFeed.lastError, exportedAt: channelFeed.exportedAt }).from(channelFeed).where(inArray(channelFeed.productId, ids)),
    db.select({ id: stayClash.id, productId: stayClash.productId, onDate: stayClash.onDate, parties: stayClash.parties, handled: stayClash.handled }).from(stayClash).where(and(eq(stayClash.organizationId, organizationId), isNull(stayClash.resolvedAt))).orderBy(stayClash.onDate)
  ])
  const spans: StayCalendarSpan[] = [
    ...joinNights(held.map(h => ({ ...h, key: `${h.product_id} ${h.code} ${h.status} ${h.rooms}`, date: h.on_date }))).map(r => ({ productId: r.first.product_id, from: r.from, to: r.to, via: 'here' as const, label: r.first.contact_name, code: r.first.code, ...(r.first.status === 'active' ? { paying: true } : {}), ...(Number(r.first.rooms) > 1 ? { rooms: Number(r.first.rooms) } : {}) })),
    ...joinNights(nights.filter(n => !n.echo && (n.kind !== 'closed' || n.closedCounts)).map(n => ({ ...n, key: `${n.feedId} ${n.kind} ${n.eventOn}`, date: n.onDate }))).map(r => ({ productId: r.first.productId, from: r.from, to: r.to, via: r.first.channel, label: r.first.name, kind: r.first.kind }))
  ]
  /** Rooms on sale here, by stay and night: none for a stay that isn't published */
  const rooms = new Map<string, number>()
  for (const p of all) {
    if (p.status !== 'published') continue
    for (const s of slotsFor(rules.filter(r => r.productId === p.id), exceptions.filter(e => e.productId === p.id), from, days)) if (!s.closed) rooms.set(`${p.id} ${s.onDate}`, Math.max(rooms.get(`${p.id} ${s.onDate}`) ?? 0, s.capacity))
  }
  const stays = all.filter(p => p.status === 'published' || spans.some(s => s.productId === p.id && s.from <= last && s.to > from))
  // A suite, then its rooms
  const order = stays.filter(p => !p.whole || !stays.some(x => x.id === p.whole)).flatMap(p => [p, ...stays.filter(x => x.whole === p.id)])
  return {
    from,
    days,
    stays: order.map((p) => {
      const mine = spans.filter(s => s.productId === p.id)
      const states: Record<string, StayNightState> = {}
      for (let i = 0; i < days; i++) {
        const d = addDaysIso(from, i)
        const onSale = rooms.get(`${p.id} ${d}`) ?? 0
        const taken = takenOn(space, p.id, d)
        // Full with nobody of its own in it: a room sharing its space was sold
        if (taken > 0 && taken >= onSale) states[d] = 'shared'
        else if (!onSale) states[d] = 'closed'
      }
      return { id: p.id, name: p.name, partOf: p.whole && stays.some(x => x.id === p.whole) ? p.whole : null, supplier: p.supplierId === organizationId ? null : p.supplier, rows: stayRows(mine, states, from, days) }
    }),
    clashes: clashes.map(c => ({ id: c.id, productId: c.productId, onDate: c.onDate, parties: c.parties, handled: c.handled })),
    channels: feeds.map(f => ({ id: f.id, productId: f.productId, stay: all.find(p => p.id === f.productId)?.name ?? '', name: f.name, lastReadAt: f.lastReadAt?.toISOString() ?? null, lastError: f.lastError, exportedAt: f.exportedAt?.toISOString() ?? null }))
  }
}
