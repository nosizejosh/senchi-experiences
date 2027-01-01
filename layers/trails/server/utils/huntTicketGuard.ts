import { and, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { hunt, huntSponsor, huntTicket, sponsor } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { namesSponsor } from '../../shared/utils/sponsor'

/**
 * What the rest of the app may not do to a public hunt's promise (#1114, D517,
 * D518), asked by Catalogue and by cancelling. Apart from the hunt's own
 * files, which need the booking layer, so that neither imports the other in a
 * circle.
 */
type Db = Pick<ReturnType<typeof getAdminDB>, 'select' | '$count' | 'execute'>
const today = () => new Date().toISOString().slice(0, 10)
const refuse = (statusMessage: string) => createError({ statusCode: 409, statusMessage })

/** On sale, being settled, or going ahead and not over */
export const huntStanding = () => or(inArray(huntTicket.status, ['on_sale', 'moving', 'refunding']), and(eq(huntTicket.status, 'going'), gte(huntTicket.onDate, today())))!
const stands = async (db: Db, productId: string) => await db.$count(huntTicket, and(eq(huntTicket.productId, productId), huntStanding())) > 0

/** Its start times are the hunt's own: none added, taken off or changed while it stands */
export async function keepHuntTimes(db: Db, productId: string): Promise<void> {
  if (await stands(db, productId)) throw refuse('A public hunt is on sale as this product, so its days and times stay as they were sold. To stop selling, close the day; to end it, call it off in System → Hunts.')
}

/**
 * Closing a day is always allowed: nobody new books it, and whoever has stays.
 * Opening one that a hunt left is not (nobody would decide it again), nor is
 * giving a hunt's day other places than it was sold with.
 */
export async function keepHuntDay(db: Db, productId: string, date: string, how: 'open' | 'places'): Promise<void> {
  const left = await db.$count(huntTicket, and(eq(huntTicket.productId, productId), or(eq(huntTicket.movedFrom, date), and(eq(huntTicket.onDate, date), inArray(huntTicket.status, ['moving', 'refunding', 'refunded'])))))
  if (left) throw refuse('A public hunt left this day when it was moved or refunded, so it stays closed. Put another hunt on sale for a new day.')
  // Opened again, the day would take as many as it was sold with, not what its marshals look after (#1336)
  const open = how === 'open' && await db.$count(hunt, and(isNull(hunt.stoppedAt), inArray(hunt.ticketId, db.select({ id: huntTicket.id }).from(huntTicket).where(and(eq(huntTicket.productId, productId), eq(huntTicket.onDate, date))))))
  if (open) throw refuse('This day\'s hunt is open, with its marshals and teams set, so the day stays as it is.')
  if (how === 'places' && await stands(db, productId)) throw refuse('A public hunt is on sale as this product, with the most players it was sold with. That can\'t change now.')
}

type Facts = { id: string, name: string, kind: string, priceBasis: string, bookingMode: string, status: string, inStay: string, dailyInstantAllotment: number }
/** What a save in Catalogue would break, in words; null when nothing. A price may change: whoever has paid keeps theirs */
export async function huntProductProblem(db: Db, p: Facts, next: Omit<Facts, 'id' | 'inStay'>): Promise<string | null> {
  if (next.name !== p.name) {
    const theirs = await db.select({ name: sponsor.name }).from(huntSponsor).innerJoin(sponsor, eq(sponsor.id, huntSponsor.sponsorId))
      .leftJoin(huntTicket, eq(huntTicket.id, huntSponsor.ticketId)).leftJoin(hunt, eq(hunt.id, huntSponsor.huntId))
      .where(or(eq(huntTicket.productId, p.id), eq(hunt.productId, p.id)))
    const named = theirs.find(s => namesSponsor(next.name, s.name))
    if (named) return `${named.name} sponsors a hunt of this product, and its name would be on bookings and invoices. Give it another name.`
  }
  const sold = next.kind !== p.kind || next.priceBasis !== p.priceBasis || next.bookingMode !== p.bookingMode || (next.dailyInstantAllotment !== p.dailyInstantAllotment && next.dailyInstantAllotment > 0) || (p.status === 'published' && next.status !== 'published')
  return sold && await stands(db, p.id) ? 'A public hunt is on sale as this product, so how it is sold stays as it is. To stop selling, close its day; to end it, call it off in System → Hunts.' : null
}

/** A booking whose hunt moved and which is on its new day now: the site moved it, or a person did after it gave up. One with other stops is a person's to settle: its stay isn't refunded for a hunt */
export const movedAlong = sql`x.to_do = 'move' and t.moved_from = x.from_date and b.on_date = t.on_date and (x.state = 'done' or (x.state = 'raised' and not exists (select 1 from booking_line l where l.booking_id = b.id and l.product_id is distinct from t.product_id and l.status not in ('cancelled', 'declined'))))`

/**
 * Somebody whose hunt moved was promised all their money back if the new day
 * doesn't suit them, until it is counted again. Until when, or null: whoever
 * cancels for them, the terms don't apply (`cancelBooking()`). Somebody who
 * asked in time keeps the promise until the hunt starts, however long staff
 * take to cancel it.
 */
export async function promisedInFull(db: Db, bookingId: string): Promise<Date | null> {
  const [r] = (await db.execute(sql`
    select case when x.asked_back_at is null then t.decide_at else (t.on_date + t.starts::time) at time zone 'UTC' end as until from hunt_ticket_booking x join hunt_ticket t on t.id = x.ticket_id join booking b on b.id = x.booking_id
    where x.booking_id = ${bookingId}::uuid and ${movedAlong}
      and ((t.status = 'on_sale' and t.decide_at > now()) or x.asked_back_at is not null) limit 1`)).rows as Array<{ until: Date | string }>
  return r ? new Date(r.until) : null
}
