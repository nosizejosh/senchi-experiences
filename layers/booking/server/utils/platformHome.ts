import { and, desc, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm'
import { booking, bookingLine, moneyAttention, organization, payment, payout } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { bookingMarginPesewas, type MarginLine } from '../../shared/utils/platformHome'
import { changePercent, previousRange, revenueBuckets, type HomePeriod } from '../../shared/utils/staff'

const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)

/** Payouts still to be paid: not yet marked paid (a failed transfer is owed again) */
const OWED = ['owed', 'sending', 'awaiting_otp', 'failed']

/**
 * The 82Brands Home (#524, D188): the same figures as a host's Home, across
 * every host, in pesewas, worked out here. The caller is a sys-admin (the
 * route checks). Guest contact details never appear: bookings are shown
 * by code, host, day, status and amount.
 *
 * Dates follow the host Home: bookings by the day they were made, money by
 * the day Paystack confirmed it. Margin is dated like money: the day the
 * booking's first payment was confirmed. It is before Paystack's fees and
 * after any offer code's amount off.
 */
export async function homeForPlatform(q: { from: string, to: string, period: HomePeriod }) {
  const db = getAdminDB()
  const made = async (from: string, to: string) => {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(booking)
      .where(and(ne(booking.status, 'expired'), gte(booking.createdAt, new Date(`${from}T00:00:00Z`)), lt(booking.createdAt, dayAfter(to))))
    return r?.n ?? 0
  }
  const paid = (from: string, to: string) => db.select({ paidAt: payment.paidAt, amountPesewas: payment.amountPesewas })
    .from(payment)
    .where(and(eq(payment.status, 'success'), gte(payment.paidAt, new Date(`${from}T00:00:00Z`)), lt(payment.paidAt, dayAfter(to))))
  /** Each booking's margin, on the day its first payment was confirmed, for first payments in the range */
  const margins = async (from: string, to: string) => {
    const firsts = await db.select({ bookingId: payment.bookingId, paidAt: sql<Date>`min(${payment.paidAt})` })
      .from(payment).where(and(eq(payment.status, 'success'), sql`${payment.paidAt} is not null`))
      .groupBy(payment.bookingId)
      .having(and(sql`min(${payment.paidAt}) >= ${new Date(`${from}T00:00:00Z`)}`, sql`min(${payment.paidAt}) < ${dayAfter(to)}`))
    if (!firsts.length) return [] as Array<{ paidAt: Date, amountPesewas: number }>
    const ids = firsts.map(f => f.bookingId)
    const [bookings, lines] = await Promise.all([
      db.select({ id: booking.id, status: booking.status, discountPesewas: booking.discountPesewas }).from(booking).where(inArray(booking.id, ids)),
      db.select({
        bookingId: bookingLine.bookingId, supplierOrganizationId: bookingLine.supplierOrganizationId, status: bookingLine.status,
        units: bookingLine.units, amountPesewas: bookingLine.amountPesewas, unitNetPesewas: bookingLine.unitNetPesewas, netPesewas: bookingLine.netPesewas
      }).from(bookingLine).where(inArray(bookingLine.bookingId, ids))
    ])
    const status = new Map(bookings.map(b => [b.id, b]))
    const byBooking = new Map<string, MarginLine[]>()
    for (const l of lines) byBooking.set(l.bookingId, [...(byBooking.get(l.bookingId) ?? []), l])
    return firsts.map(f => ({ paidAt: new Date(f.paidAt), amountPesewas: bookingMarginPesewas(status.get(f.bookingId)?.status ?? 'expired', byBooking.get(f.bookingId) ?? [], status.get(f.bookingId)?.discountPesewas ?? 0) }))
  }
  const before = previousRange(q.from, q.to)
  const [now, was, payments, paymentsBefore, margin, marginBefore, due, attention, latest] = await Promise.all([
    made(q.from, q.to), made(before.from, before.to), paid(q.from, q.to), paid(before.from, before.to),
    margins(q.from, q.to), margins(before.from, before.to),
    db.select({ n: sql<number>`count(*)::int`, pesewas: sql<number>`coalesce(sum(${payout.amountPesewas} - ${payout.withheldPesewas} - ${payout.splitPesewas} - ${payout.chargePesewas}), 0)::int` })
      .from(payout).where(and(inArray(payout.status, OWED), sql`${payout.amountPesewas} - ${payout.withheldPesewas} - ${payout.splitPesewas} - ${payout.chargePesewas} > 0`)),
    db.select({ n: sql<number>`count(*)::int`, pesewas: sql<number>`coalesce(sum(${moneyAttention.amountPesewas}), 0)::int` })
      .from(moneyAttention).where(eq(moneyAttention.status, 'open')),
    db.select({
      code: booking.code, hostName: organization.name, hostSlug: organization.slug, date: booking.onDate, status: booking.status, totalPesewas: booking.totalPesewas
    }).from(booking).innerJoin(organization, eq(organization.id, booking.organizationId))
      .where(and(ne(booking.status, 'expired'), gte(booking.createdAt, new Date(`${q.from}T00:00:00Z`)), lt(booking.createdAt, dayAfter(q.to))))
      .orderBy(desc(booking.createdAt)).limit(10)
  ])
  const sum = (rows: Array<{ amountPesewas: number }>) => rows.reduce((n, r) => n + r.amountPesewas, 0)
  const collected = sum(payments)
  const marginNow = sum(margin)
  const asEvents = (rows: Array<{ paidAt: Date | null, amountPesewas: number }>) => rows.filter(r => r.paidAt).map(r => ({ paidAt: r.paidAt!, amountPesewas: r.amountPesewas }))
  const collectedSeries = revenueBuckets(asEvents(payments), q.from, q.to, q.period)
  const marginSeries = revenueBuckets(asEvents(margin), q.from, q.to, q.period)
  return {
    from: q.from, to: q.to, period: q.period,
    bookings: { value: now, change: changePercent(now, was) },
    collected: { pesewas: collected, change: changePercent(collected, sum(paymentsBefore)) },
    margin: { pesewas: marginNow, change: changePercent(marginNow, sum(marginBefore)) },
    payoutsDue: { count: due[0]?.n ?? 0, pesewas: due[0]?.pesewas ?? 0 },
    attention: { count: attention[0]?.n ?? 0, pesewas: attention[0]?.pesewas ?? 0 },
    series: collectedSeries.map((c, i) => ({ date: c.date, collectedPesewas: c.pesewas, marginPesewas: marginSeries[i]?.pesewas ?? 0 })),
    latest
  }
}
