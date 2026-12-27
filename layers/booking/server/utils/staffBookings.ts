import type { TaxBreakdown } from '../../../catalogue/shared/utils/tax'
import { and, asc, desc, eq, gte, ilike, inArray, lt, ne, or, sql, type SQL } from 'drizzle-orm'
import { auditLog, booking, bookingLine, bookingNote, corporateAccount, moneyAttention, organization, payment, paymentRefund, theme, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { bookingMoney, paymentNet } from '../../shared/utils/payments'
import { sentPesewas } from '../../shared/utils/refundRules'
import { ACTIVE_STATUSES, changePercent, guestWhatsApp, previousRange, revenueBuckets, safeDetails, todayLists, type HomePeriod, type TodayBooking } from '../../shared/utils/staff'
import { moneyIn } from './moneyIn'
import { todayOrders } from './inStayHost'
import { staffChanges } from './weatherChanges'
import { bookingView } from './bookingView'
import { aiWayOf } from '../../../catalogue/shared/utils/aiTraffic'
import { bookingToken } from './bookingLink'
import { linkKeep } from './retentionPeriods'
import { cardPricesFor, invoicesOf } from './corporate'
import { creditOffer, creditView } from './credit'
import { leftForMany } from './owed'
import { unsentSql } from './changesOwedBack'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { HOST_BOOKING_RULES } from '../../shared/utils/hostBookingRules'

/**
 * The back office's bookings (#45, D104), for one host. The host comes from
 * the address and the caller's access is checked by the route before any
 * of these run. Staff read the guest's contact here (the host's own
 * booking, D24); it is never logged or written to the audit log.
 */

const PAGE = 25

const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)

/** Money received per booking: paid less processed refunds, and on credit less those on their way too (#844, D342); not a payment held for a refund or a weather change's other parts (D268, #642), nor what a cheaper change still owes back */
// Paid in, less refunds out. "booking"."id" is spelt out: Drizzle prints ${booking.id} as a bare
// "id", which inside these subqueries would mean the payment's or refund's own id.
const netSql = sql<number>`coalesce((select sum(p.amount_pesewas) from payment p where p.booking_id = "booking"."id" and p.status = 'success' and p.refund_held_at is null), 0)
  - coalesce((select sum(r.amount_pesewas) from payment_refund r where r.booking_id = "booking"."id" and (r.status = 'processed' or (r.status = 'pending' and "booking"."on_credit_at" is not null))), 0)
  - coalesce((select sum((x->>'amountPesewas')::int) from weather_change w cross join lateral jsonb_array_elements(w.backs) x where w.booking_id = "booking"."id" and w.status = 'applied' and w.refund_sent_at is null and jsonb_typeof(w.backs) = 'array'), 0)
  - case when "booking"."on_credit_at" is null then 0 else ${unsentSql(sql`"booking"."id"`)} end
  + coalesce((select sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end) from bank_transfer t where t.booking_id = "booking"."id" and t.status = 'received'), 0)`

/** The occasion's name for staff ("Birthday or anniversary"), or its slug if the theme has gone */
const themeNameSql = sql<string>`coalesce((select t.name from theme t where t.slug = "booking"."theme_slug"), "booking"."theme_slug")`

export interface ListQuery {
  q?: string
  status?: string
  when?: 'upcoming' | 'past' | 'all'
  page?: number
  /** Through AI assistants (#431): made by one (API), sent by one (its link), or either */
  came?: 'made' | 'sent' | 'ai'
  /** One assistant, as Home's card names it: its tag (chatgpt.com) or the cleaned source tag */
  assistant?: string
  /** Made (created) on these Ghana days, as Home's dates count them */
  madeFrom?: string
  madeTo?: string
}

/** At most this many candidates are sorted by where they came from (made by an agent or tagged); past it the list says so */
const CAME_LIMIT = 20_000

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
  if (query.madeFrom) where.push(gte(booking.createdAt, new Date(`${query.madeFrom}T00:00:00Z`)))
  if (query.madeTo) where.push(lt(booking.createdAt, dayAfter(query.madeTo)))
  const page = Math.max(1, Math.min(400, query.page ?? 1))
  const fields = {
    id: booking.id,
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
    createdAt: booking.createdAt,
    source: booking.source,
    agentName: booking.agentName
  }
  const order = [query.when === 'past' ? desc(booking.onDate) : asc(booking.onDate), desc(booking.createdAt)]
  // Where it came from is worked out by aiWayOf(), the rule Home's card counts by (D113, D130), so the
  // filter runs here: only bookings an agent made or that carry a source tag can match
  const shape = (r: { source: string | null, agentName: string | null, createdVia: string, status: string, netPesewas: number } & Record<string, unknown>) => {
    const { source: _s, agentName: _a, ...rest } = r
    return { ...rest, netPesewas: Number(r.netPesewas), came: aiWayOf(r) }
  }
  if (query.came || query.assistant) {
    // A light scan of the candidates (made by an agent, or with a source tag): what aiWayOf() needs, no money,
    // in the list's order; then only the page's rows are read in full
    where.push(or(eq(booking.createdVia, 'agent'), sql`${booking.source} is not null`)!)
    const scan = await db.select({ id: booking.id, source: booking.source, agentName: booking.agentName, createdVia: booking.createdVia, status: booking.status })
      .from(booking).where(and(...where)).orderBy(...order).limit(CAME_LIMIT + 1)
    const truncated = scan.length > CAME_LIMIT
    const matched = scan.slice(0, CAME_LIMIT).filter((r) => {
      const c = aiWayOf(r)
      return c && (!query.came || query.came === 'ai' || c.way === query.came) && (!query.assistant || c.who === query.assistant)
    }).map(r => r.id)
    const ids = matched.slice((page - 1) * PAGE, page * PAGE)
    const rows = ids.length ? await db.select(fields).from(booking).where(inArray(booking.id, ids)) : []
    const byId = new Map(rows.map(r => [r.id, r]))
    return { bookings: ids.map(id => shape(byId.get(id)!)).map(({ id: _id, ...r }) => r), total: matched.length, page, pageSize: PAGE, truncated }
  }
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(booking).where(and(...where))
  const rows = await db.select(fields).from(booking).where(and(...where)).orderBy(...order).limit(PAGE).offset((page - 1) * PAGE)
  return { bookings: rows.map(shape).map(({ id: _id, ...r }) => r), total: n, page, pageSize: PAGE, truncated: false }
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
    inStayPesewas: booking.inStayPesewas,
    split: booking.split,
    onCreditAt: booking.onCreditAt,
    cancelChargePesewas: booking.cancelChargePesewas,
    balanceDueDate: booking.balanceDueDate,
    holdExpiresAt: booking.holdExpiresAt,
    quoteValidUntil: booking.quoteValidUntil,
    createdAt: booking.createdAt
  }).from(booking).where(and(
    eq(booking.organizationId, organizationId),
    inArray(booking.status, [...ACTIVE_STATUSES]),
    // A request waits however old its day; anything else has a day still to come
    // A booking on credit stays until it's paid: its due day comes after the trip (#583, D254)
    or(eq(booking.status, 'requested'), sql`${booking.onDate} >= ${yesterday}`, sql`${booking.onCreditAt} is not null`)
  )).orderBy(asc(booking.onDate))
  const ids = rows.map(r => r.id)
  const lines = ids.length
    ? await db.select({ bookingId: bookingLine.bookingId, label: bookingLine.label, asked: bookingLine.asked, status: bookingLine.status, partnerDueAt: bookingLine.partnerDueAt, sortOrder: bookingLine.sortOrder })
      .from(bookingLine).where(inArray(bookingLine.bookingId, ids)).orderBy(asc(bookingLine.sortOrder))
    : []
  const byBooking = new Map<string, TodayBooking['lines']>()
  for (const l of lines) byBooking.set(l.bookingId, [...(byBooking.get(l.bookingId) ?? []), l])
  // The host's own, else System → Bookings' (#657, #674): when a quote request is late, and how soon a balance shows
  const { quoteLateHours, balanceAheadDays } = await rulesNow(HOST_BOOKING_RULES, organizationId)
  // Only the balances Today can list (#918)
  const left = await leftForMany(db, rows.filter(r => (r.status === 'confirmed' || r.status === 'balance_due') && r.balanceDueDate))
  return todayLists(rows.map(r => ({ ...r, leftPesewas: left.get(r.id)?.leftPesewas ?? 0, lines: byBooking.get(r.id) ?? [] })), now, { quoteLateHours, balanceAheadDays }, await todayOrders(organizationId, now))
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
  const [lines, payments, refunds, history, notes] = await Promise.all([
    db.select({ product: bookingLine.productSlug, supplier: organization.name, supplierSlug: organization.slug, supplierId: bookingLine.supplierOrganizationId, answeredAt: bookingLine.answeredAt })
      .from(bookingLine).leftJoin(organization, eq(organization.id, bookingLine.supplierOrganizationId))
      .where(eq(bookingLine.bookingId, b.id)).orderBy(asc(bookingLine.sortOrder)),
    db.select().from(payment).where(eq(payment.bookingId, b.id)).orderBy(asc(payment.createdAt)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id)).orderBy(asc(paymentRefund.createdAt)),
    db.select({ at: auditLog.createdAt, action: auditLog.action, details: auditLog.details, by: user.name })
      .from(auditLog).leftJoin(user, sql`${user.id} = ${auditLog.userId}`)
      .where(and(eq(auditLog.targetType, 'booking'), eq(auditLog.targetId, b.code)))
      .orderBy(asc(auditLog.createdAt), asc(auditLog.id)).limit(200),
    // Staff notes (#379, D147): with who wrote them, in the history; never in the guest's view
    db.select({ at: bookingNote.createdAt, body: bookingNote.body, by: user.name }).from(bookingNote).leftJoin(user, eq(user.id, bookingNote.authorId))
      .where(eq(bookingNote.bookingId, b.id)).orderBy(desc(bookingNote.createdAt)).limit(200)
  ])
  const supplierOf = new Map(lines.map(l => [l.product, l]))
  // The company it's for, its card's prices while it's being quoted, and its invoices (#63, D223, D224)
  const [found] = b.corporateAccountId ? await db.select({ id: corporateAccount.id, name: corporateAccount.name, tin: corporateAccount.tin, billingEmail: corporateAccount.billingEmail }).from(corporateAccount).where(eq(corporateAccount.id, b.corporateAccountId)).limit(1) : []
  // Where an emailed invoice goes (#584, D255): a person's address, for owners and admins only
  const company = found ? { ...found, billingEmail: opts.canEdit ? found.billingEmail : null } : undefined
  const cardPrices = company && ['requested', 'quoted'].includes(b.status) ? await cardPricesFor(b) : {}
  const invoices = await invoicesOf(b.id)
  const link = opts.canEdit ? `${opts.origin}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, linkDay(b), await linkKeep()))}` : null
  // A request has no price yet: nothing to send until it's quoted. A quote inside the
  // balance window, or under a 100% deposit, is paid in full (D57), so the words follow the money
  const first = b.contactName.split(' ')[0]
  const cedis = (p: number | null) => `GH₵${((p ?? 0) / 100).toLocaleString('en-GH', { maximumFractionDigits: 2 })}`
  const inFull = view.depositPesewas != null && view.depositPesewas === view.totalPesewas
  const message = !link || b.status === 'requested'
    ? null
    : b.status === 'quoted'
      ? `Hello ${first}, here is your quote for ${b.onDate}: ${cedis(view.totalPesewas)}. ${inFull ? `Pay it in full by ${b.quoteValidUntil}` : `Pay the deposit of ${cedis(view.depositPesewas)} by ${b.quoteValidUntil}`} to book it: ${link}`
      : `Hello ${first}, here is your booking ${b.code} for ${b.onDate}: ${link}`
  // Staff see every tax (#549, D215), whatever guests are shown
  const breakdown = b.taxBreakdown as TaxBreakdown | null
  return {
    /** Weather changes (#590, D261): who must answer, who has, the money, and a refund to send */
    staffWeatherChanges: await staffChanges(b.id),
    ...view,
    staffTaxes: breakdown && breakdown.taxes.length ? { netPesewas: breakdown.netPesewas, taxes: breakdown.taxes.map(t => ({ label: t.label, rateBp: t.rateBp, amountPesewas: t.amountPesewas })) } : null,
    themeName: named?.name ?? b.themeSlug,
    contact: { name: b.contactName, phone: b.contactPhone, email: b.contactEmail },
    createdVia: b.createdVia,
    agentName: b.agentName,
    cancelledAt: b.cancelledAt,
    quotedAt: b.quotedAt,
    lines: view.lines.map(l => ({ ...l, supplier: supplierOf.get(l.product)?.supplier ?? null, answeredAt: supplierOf.get(l.product)?.answeredAt ?? null, ownStop: supplierOf.get(l.product)?.supplierId === b.organizationId })),
    payments: payments.map(p => ({
      reference: p.reference,
      purpose: p.purpose,
      amountPesewas: p.amountPesewas,
      status: p.status,
      channel: p.channel,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
      refundedPesewas: paymentNet(p, refunds).sentBack,
      refunds: refunds.filter(r => r.paymentId === p.id).map(r => ({ amountPesewas: sentPesewas(r), roundedUpPesewas: r.roundedUpPesewas, priceOffPesewas: r.priceOffPesewas, reason: r.reason, status: r.status, createdAt: r.createdAt }))
    })),
    ...bookingMoney(payments, refunds),
    refundedPesewas: payments.reduce((n, p) => n + paymentNet(p, refunds).sentBack, 0),
    onItsWayPesewas: payments.reduce((n, p) => n + paymentNet(p, refunds).onItsWay, 0),
    ...(b.status === 'refunded' ? { netPesewas: 0 } : {}),
    history: [
      ...history.map(h => ({ at: h.at, action: h.action, by: h.by ?? null, details: safeDetails(h.details), note: null as string | null })),
      ...notes.map(n => ({ at: n.at, action: 'note', by: n.by ?? null, details: null, note: n.body }))
    ].sort((x, y) => x.at.getTime() - y.at.getTime()),
    company: company ?? null,
    cardPrices,
    invoices,
    /** On credit (#583, D254): the due day, what's left, overdue and the bank transfers; or, for a company with terms, what credit would do */
    credit: await creditView(b),
    creditOffer: opts.canEdit && company ? await creditOffer(b) : null,
    canEdit: opts.canEdit,
    guestLink: link,
    whatsapp: message ? guestWhatsApp(b.contactPhone, message) : null
  }
}


/**
 * Home's figures for a host (#45, D104), `from` to `to` by Ghana's clock:
 * bookings made (not counting places let go at checkout) and their guests,
 * money collected (payments confirmed and companies' bank transfers, as
 * Reports' Takings; refunds aren't taken off), open money problems, a chart of what came in, and the
 * latest bookings with the guest's name only. Each count has its change
 * against the same number of days before.
 */
export async function homeForHost(organizationId: string, q: { from: string, to: string, period: HomePeriod }) {
  const db = getAdminDB()
  const made = async (from: string, to: string) => {
    const [r] = await db.select({ n: sql<number>`count(*)::int`, guests: sql<number>`coalesce(sum(${booking.guests}), 0)::int` }).from(booking).where(and(
      eq(booking.organizationId, organizationId), ne(booking.status, 'expired'),
      gte(booking.createdAt, new Date(`${from}T00:00:00Z`)), lt(booking.createdAt, dayAfter(to))
    ))
    return r ?? { n: 0, guests: 0 }
  }
  // The same money as Reports' Takings: a company's bank transfers too (#802, D370)
  const paid = (from: string, to: string) => moneyIn(organizationId, from, to)
  const before = previousRange(q.from, q.to)
  const [now, was, payments, paymentsBefore, attention, latest] = await Promise.all([
    made(q.from, q.to), made(before.from, before.to), paid(q.from, q.to), paid(before.from, before.to),
    db.select({ n: sql<number>`count(*)::int`, pesewas: sql<number>`coalesce(sum(${moneyAttention.amountPesewas}), 0)::int` })
      .from(moneyAttention).innerJoin(booking, eq(booking.code, moneyAttention.bookingCode))
      .where(and(eq(booking.organizationId, organizationId), eq(moneyAttention.status, 'open'))),
    db.select({ code: booking.code, date: booking.onDate, status: booking.status, contactName: booking.contactName, totalPesewas: booking.totalPesewas, theme: themeNameSql, createdAt: booking.createdAt })
      .from(booking).where(and(eq(booking.organizationId, organizationId), ne(booking.status, 'expired'),
        gte(booking.createdAt, new Date(`${q.from}T00:00:00Z`)), lt(booking.createdAt, dayAfter(q.to))))
      .orderBy(desc(booking.createdAt)).limit(10)
  ])
  const sum = (rows: Array<{ amountPesewas: number }>) => rows.reduce((n, r) => n + r.amountPesewas, 0)
  const collected = sum(payments)
  const collectedBefore = sum(paymentsBefore)
  return {
    from: q.from, to: q.to, period: q.period,
    bookings: { value: now.n, change: changePercent(now.n, was.n) },
    guests: { value: now.guests, change: changePercent(now.guests, was.guests) },
    collected: { pesewas: collected, change: changePercent(collected, collectedBefore) },
    attention: { count: attention[0]?.n ?? 0, pesewas: attention[0]?.pesewas ?? 0 },
    series: revenueBuckets(payments, q.from, q.to, q.period),
    latest
  }
}

