import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { channelFeed, organization, product, scheduleException, scheduleRule, stayClash } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { addDaysIso } from '../../../catalogue/shared/utils/quote'
import { slotsFor } from '../../../catalogue/shared/utils/slots'
import { joinNights, stayRows, type StayCalendarSpan, type StayNightState } from '../../shared/utils/stayCalendar'
import { takenOn } from '../../shared/utils/staySpace'
import { readChannelNights } from './channelNights'
import { readStaySpace } from './staySpace'

/**
 * Every stay a host sells, night by night, whoever sold it (#145, D324):
 * bookings here, guests paying now, each channel's nights, dates not on sale
 * and rooms taken by one sharing their space, from the same tables that
 * decide what a guest can book. Our own nights coming back from a channel
 * are left out. A guest's name, never their phone or email.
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
  // One more night each side, so a stay that starts before or goes on after says so
  const held = (await db.execute(sql`
    select s.product_id, s.on_date::text as on_date, b.code, b.contact_name, h.status
    from hold h join slot s on s.id = h.slot_id join booking b on b.id = h.booking_id
    where s.product_id in (${list}) and s.on_date between ${addDaysIso(from, -1)}::date and ${addDaysIso(last, 1)}::date
      and (h.status = 'converted' or (h.status = 'active' and h.expires_at > now()))`)).rows as Array<{ product_id: string, on_date: string, code: string, contact_name: string, status: string }>
  const [nights, rules, exceptions, space, feeds, clashes] = await Promise.all([
    readChannelNights(db, ids, addDaysIso(from, -1), addDaysIso(last, 1)),
    db.select().from(scheduleRule).where(inArray(scheduleRule.productId, ids)),
    db.select().from(scheduleException).where(inArray(scheduleException.productId, ids)),
    readStaySpace(db, ids, from, last),
    db.select({ id: channelFeed.id, productId: channelFeed.productId, name: channelFeed.name, lastReadAt: channelFeed.lastReadAt, lastError: channelFeed.lastError, exportedAt: channelFeed.exportedAt }).from(channelFeed).where(inArray(channelFeed.productId, ids)),
    db.select({ id: stayClash.id, productId: stayClash.productId, onDate: stayClash.onDate, parties: stayClash.parties, handled: stayClash.handled }).from(stayClash).where(and(eq(stayClash.organizationId, organizationId), isNull(stayClash.resolvedAt))).orderBy(stayClash.onDate)
  ])
  const spans: StayCalendarSpan[] = [
    ...joinNights(held.map(h => ({ ...h, key: `${h.product_id} ${h.code} ${h.status}`, date: h.on_date }))).map(r => ({ productId: r.first.product_id, from: r.from, to: r.to, via: 'here' as const, label: r.first.contact_name, code: r.first.code, ...(r.first.status === 'active' ? { paying: true } : {}) })),
    ...joinNights(nights.filter(n => !n.echo).map(n => ({ ...n, key: `${n.feedId} ${n.kind} ${n.eventOn}`, date: n.onDate }))).map(r => ({ productId: r.first.productId, from: r.from, to: r.to, via: r.first.channel, label: r.first.name, kind: r.first.kind }))
  ]
  const open = new Map<string, Set<string>>()
  for (const id of ids) open.set(id, new Set(slotsFor(rules.filter(r => r.productId === id), exceptions.filter(e => e.productId === id), from, days).filter(s => !s.closed && s.capacity > 0).map(s => s.onDate)))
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
        // Taken with nobody of its own in it: a room sharing its space was sold
        if (takenOn(space, p.id, d) > 0 && !mine.some(s => s.from <= d && s.to > d)) states[d] = 'shared'
        else if (!open.get(p.id)!.has(d)) states[d] = 'closed'
      }
      return { id: p.id, name: p.name, partOf: p.whole && stays.some(x => x.id === p.whole) ? p.whole : null, supplier: p.supplierId === organizationId ? null : p.supplier, rows: stayRows(mine, states, from, days) }
    }),
    clashes: clashes.map(c => ({ id: c.id, productId: c.productId, onDate: c.onDate, parties: c.parties, handled: c.handled })),
    channels: feeds.map(f => ({ id: f.id, productId: f.productId, stay: all.find(p => p.id === f.productId)?.name ?? '', name: f.name, lastReadAt: f.lastReadAt?.toISOString() ?? null, lastError: f.lastError, exportedAt: f.exportedAt?.toISOString() ?? null }))
  }
}
