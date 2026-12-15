import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm'
import { auditLog, booking, bookingLine, organization, payment, paymentRefund, theme, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { bookingMoney, paymentNet } from '../../shared/utils/payments'
import { ACTIVE_STATUSES, guestWhatsApp, safeDetails, todayLists, type TodayBooking } from '../../shared/utils/staff'
import { bookingView } from './bookingView'
import { bookingToken } from './bookingLink'

/**
 * The back office's bookings (#45, D104), for one host. The host comes from
 * the address and the caller's access is checked by the route before any
 * of these run. Staff read the guest's contact here (the host's own
 * booking, D24); it is never logged or written to the audit log.
 */

const PAGE = 25

/** Money received per booking: paid less processed refunds */
// Paid in, less refunds out. "booking"."id" is spelt out: Drizzle prints ${booking.id} as a bare
// "id", which inside these subqueries would mean the payment's or refund's own id.
const netSql = sql<number>`coalesce((select sum(p.amount_pesewas) from payment p where p.booking_id = "booking"."id" and p.status = 'success'), 0)
  - coalesce((select sum(r.amount_pesewas) from payment_refund r where r.booking_id = "booking"."id" and r.status = 'processed'), 0)`

/** The occasion's name for staff ("Birthday or anniversary"), or its slug if the theme has gone */
const themeNameSql = sql<string>`coalesce((select t.name from theme t where t.slug = "booking"."theme_slug"), "booking"."theme_slug")`

export interface ListQuery { q?: string, status?: string, when?: 'upcoming' | 'past' | 'all', page?: number }

/** Search and list: by code, the guest's name, phone or email; by status; upcoming (default), past or all */
export async function listBookings(organizationId: string, query: ListQuery) {
  const db = getAdminDB()
  const today = new Date().toISOString().slice(0, 10)
  const where: SQL[] = [eq(booking.organizationId, organizationId)]
  const q = query.q?.trim().slice(0, 80)
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, m => `\\${m}`)}%`
    const digits = q.replace(/\D/g, '')
    where.push(or(
      ilike(booking.code, like),
      ilike(booking.contactName, like),
      ilike(booking.contactEmail, like),
      // A phone typed as 024…, 233… or +233… finds +233…
      ...(digits.length >= 6 ? [ilike(booking.contactPhone, `%${digits.replace(/^0/, '')}%`)] : [])
    )!)
  }
  if (query.status === 'active') where.push(inArray(booking.status, [...ACTIVE_STATUSES]))
  else if (query.status) where.push(eq(booking.status, query.status as never))
  if (query.when === 'past') where.push(sql`${booking.onDate} < ${today}`)
  else if (query.when !== 'all') where.push(sql`${booking.onDate} >= ${today}`)
  const page = Math.max(1, Math.min(400, query.page ?? 1))
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(booking).where(and(...where))
  const rows = await db.select({
    code: booking.code,
    status: booking.status,
    theme: themeNameSql,
    date: booking.onDate,
    nights: booking.nights,
    guests: booking.guests,
    contactName: booking.contactName,
    totalPesewas: booking.totalPesewas,
    netPesewas: netSql,
    createdVia: booking.createdVia,
    createdAt: booking.createdAt
  }).from(booking).where(and(...where))
    .orderBy(query.when === 'past' ? desc(booking.onDate) : asc(booking.onDate), desc(booking.createdAt))
    .limit(PAGE).offset((page - 1) * PAGE)
  return { bookings: rows.map(r => ({ ...r, netPesewas: Number(r.netPesewas) })), total: n, page, pageSize: PAGE }
}

/** The host's active bookings, laid out as Today's lists */
export async function todayForHost(organizationId: string, now = new Date()) {
  const db = getAdminDB()
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)
  const rows = await db.select({
    id: booking.id,
    code: booking.code,
    status: booking.status,
    themeName: themeNameSql,
    onDate: booking.onDate,
    guests: booking.guests,
    contactName: booking.contactName,
    totalPesewas: booking.totalPesewas,
    netPesewas: netSql,
    balanceDueDate: booking.balanceDueDate,
    holdExpiresAt: booking.holdExpiresAt,
    quoteValidUntil: booking.quoteValidUntil,
    createdAt: booking.createdAt
  }).from(booking).where(and(
    eq(booking.organizationId, organizationId),
    inArray(booking.status, [...ACTIVE_STATUSES]),
    // A request waits however old its day; anything else has a day still to come
    or(eq(booking.status, 'requested'), sql`${booking.onDate} >= ${yesterday}`)
  )).limit(2000)
  const ids = rows.map(r => r.id)
  const lines = ids.length
    ? await db.select({ bookingId: bookingLine.bookingId, label: bookingLine.label, asked: bookingLine.asked, status: bookingLine.status, partnerDueAt: bookingLine.partnerDueAt, sortOrder: bookingLine.sortOrder })
      .from(bookingLine).where(inArray(bookingLine.bookingId, ids)).orderBy(asc(bookingLine.sortOrder))
    : []
  const byBooking = new Map<string, TodayBooking['lines']>()
  for (const l of lines) byBooking.set(l.bookingId, [...(byBooking.get(l.bookingId) ?? []), l])
  return todayLists(rows.map(r => ({ ...r, netPesewas: Number(r.netPesewas), lines: byBooking.get(r.id) ?? [] })), now)
}

/**
 * One booking for staff: the guest's view (bookingView) plus the contact,
 * who supplies each stop, each payment's refunds, the history from the
 * audit log, and for owners and admins the guest's own link and a WhatsApp
 * message to send it. Another host's booking is not found.
 */
export async function staffBooking(organizationId: string, code: string, opts: { canEdit: boolean, origin: string }) {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, organizationId))).limit(1)
  if (!b) return null
  const view = (await bookingView(b.id))!
  const [named] = await db.select({ name: theme.name }).from(theme).where(eq(theme.slug, b.themeSlug)).limit(1)
  const [lines, payments, refunds, history] = await Promise.all([
    db.select({ product: bookingLine.productSlug, supplier: organization.name, supplierSlug: organization.slug, answeredAt: bookingLine.answeredAt })
      .from(bookingLine).leftJoin(organization, eq(organization.id, bookingLine.supplierOrganizationId))
      .where(eq(bookingLine.bookingId, b.id)).orderBy(asc(bookingLine.sortOrder)),
    db.select().from(payment).where(eq(payment.bookingId, b.id)).orderBy(asc(payment.createdAt)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id)).orderBy(asc(paymentRefund.createdAt)),
    db.select({ at: auditLog.createdAt, action: auditLog.action, details: auditLog.details, by: user.name })
      .from(auditLog).leftJoin(user, sql`${user.id} = ${auditLog.userId}`)
      .where(and(eq(auditLog.targetType, 'booking'), eq(auditLog.targetId, b.code)))
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id)).limit(200)
  ])
  const supplierOf = new Map(lines.map(l => [l.product, l]))
  const link = opts.canEdit ? `${opts.origin}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate))}` : null
  const message = link
    ? (b.status === 'quoted'
        ? `Hello ${b.contactName.split(' ')[0]}, here is your quote for ${b.onDate}. Pay the deposit by ${b.quoteValidUntil} to book it: ${link}`
        : `Hello ${b.contactName.split(' ')[0]}, here is your booking ${b.code} for ${b.onDate}: ${link}`)
    : null
  return {
    ...view,
    themeName: named?.name ?? b.themeSlug,
    contact: { name: b.contactName, phone: b.contactPhone, email: b.contactEmail },
    createdVia: b.createdVia,
    agentName: b.agentName,
    cancelledAt: b.cancelledAt,
    quotedAt: b.quotedAt,
    lines: view.lines.map(l => ({ ...l, supplier: supplierOf.get(l.product)?.supplier ?? null, answeredAt: supplierOf.get(l.product)?.answeredAt ?? null })),
    payments: payments.map(p => ({
      reference: p.reference,
      purpose: p.purpose,
      amountPesewas: p.amountPesewas,
      status: p.status,
      channel: p.channel,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
      refundedPesewas: paymentNet(p, refunds).refunded,
      refunds: refunds.filter(r => r.paymentId === p.id).map(r => ({ amountPesewas: r.amountPesewas, reason: r.reason, status: r.status, createdAt: r.createdAt }))
    })),
    ...bookingMoney(payments, refunds),
    history: history.map(h => ({ at: h.at, action: h.action, by: h.by ?? null, details: safeDetails(h.details) })),
    canEdit: opts.canEdit,
    guestLink: link,
    whatsapp: message ? guestWhatsApp(b.contactPhone, message) : null
  }
}
