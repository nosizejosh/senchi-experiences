import type { H3Event } from 'h3'
import { and, desc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm'
import { affiliate, member, organization, partnerProfile, payout, user as userTable } from '~~/server/database/schema'
import type { LineArrival } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { resendInstance } from '~~/server/utils/drivers'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { safeSubject } from '~~/server/utils/outbox'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { receiptSettings } from '../../shared/utils/receipt'
import { openShares } from './splitCheckout'
import { askNotice, partnerTripState, toPartnerPesewas, type PartnerReason, type PartnerTripState } from '../../shared/utils/partnerPortal'
import { sendTemplate } from '~~/server/utils/messageLog'
import { reached as reachedBy } from '~~/server/utils/notify'
import { askTemplate } from '../../../messaging/shared/utils/partnerMessages'
import { answerLine } from './partnerAnswers'
import { BookingError } from './submitBooking'

/**
 * Partner logins (#64, D168, D169). The partner organisation comes from the
 * URL (/api/partner/<slug>/…), never from the request. It must be a partner.
 * Its owners and admins answer asks; its members read. A sys-admin who is not
 * a member may read (support) but never answers as the partner: staff answer
 * on the host's route, with two-step sign-in for a no (D80, D104).
 */
export async function requirePartnerAccess(event: H3Event, opts: { answer?: boolean } = {}) {
  const slug = getRouterParam(event, 'slug') ?? ''
  const access = await requireOrgAccess(event, slug)
  if (!access.org.isPartner) throw createError({ statusCode: 404, statusMessage: 'Not a partner organisation' })
  const canAnswer = access.role === 'owner' || access.role === 'admin'
  if (opts.answer && !canAnswer) throw createError({ statusCode: 403, statusMessage: 'Only the partner\'s owners and admins can answer' })
  return { ...access, canAnswer }
}

export interface PartnerStop {
  lineId: string
  code: string
  host: string
  label: string
  onDate: string
  startTime: string
  units: number | null
  unitLabel: string | null
  unitNetPesewas: number | null
  /** A stay's nights are paid at different rates (#209): the unit rate is their average */
  ratesVary: boolean
  toPartnerPesewas: number | null
  bookingMode: string
  asked: boolean
  partnerDueAt: string | null
  answeredAt: string | null
  state: PartnerTripState
  /** Booked from a surprise plan (#134, D180): don't contact the person it's for */
  surprise: boolean
  /** An airport pick-up's flight and who's on it (#540, D262): the partner tracks the flight */
  arrival: LineArrival | null
}

interface StopRow {
  id: string, code: string, host: string, label: string, on_date: string, start_time: string | null, units: number | null, unit_label: string | null
  unit_net_pesewas: number | null, net_pesewas: number | null, booking_mode: string, asked: boolean, status: string, decline_reason: string | null
  partner_due_at: string | Date | null, answered_at: string | Date | null, booking_status: string, cancel_reason: string | null, surprise: boolean
  arrival: LineArrival | null
}
interface AskRow {
  id: string, label: string, on_date: string, start_time: string | null, units: number | null, unit_label: string | null, unit_net_pesewas: number | null, net_pesewas: number | null
  partner_due_at: string | Date, product_slug: string, booking_id: string, code: string, partner_id: string, partner_slug: string, partner_name: string, surprise: boolean
}

/** Accra's date (GMT all year) */
const today = (now = new Date()) => now.toISOString().slice(0, 10)
const plusDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * The partner's own stops: lines they supply on another organisation's
 * bookings (never their own, when they are a host too). Booking codes and
 * stops only: no guest names or contacts, no guest price, no margin (D169).
 */
export async function partnerStops(partnerId: string, w: { from?: string, to?: string, order?: 'asc' | 'desc', limit?: number, askedOnly?: boolean } = {}): Promise<PartnerStop[]> {
  const rows = (await getAdminDB().execute(sql`
    select l.id, b.code, h.name as host, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, l.unit_net_pesewas, l.net_pesewas,
      l.booking_mode, l.asked, l.status, l.decline_reason, l.partner_due_at, l.answered_at, b.status as booking_status, b.cancel_reason, l.arrival,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from booking_line l
    join booking b on b.id = l.booking_id
    join organization h on h.id = b.organization_id
    where l.supplier_organization_id = ${partnerId}::uuid and b.organization_id <> ${partnerId}::uuid
      and b.status not in ('requested', 'quoted', 'awaiting_payment', 'expired')
      -- A cancelled or refunded booking only if the guest had paid for it (D169: unpaid bookings are never shown)
      and (b.status not in ('cancelled', 'refunded') or exists (select 1 from payment p where p.booking_id = b.id and p.status = 'success')
        -- …or, on credit, owes the charge this partner is paid its share of (#632, D287)
        or b.cancel_charge_pesewas > 0
        -- …or its share of a charge settled by hand is on the payout list (#921, D394)
        or b.charge_shares_at is not null)
      ${w.from ? sql`and l.on_date >= ${w.from}::date` : sql``}
      ${w.to ? sql`and l.on_date <= ${w.to}::date` : sql``}
      ${w.askedOnly ? sql`and l.status = 'requested' and b.status = 'awaiting_partner' and (l.partner_due_at is null or l.partner_due_at > now())` : sql``}
    order by l.on_date ${w.order === 'desc' ? sql`desc` : sql`asc`}, l.start_time, b.code
    limit ${Math.min(w.limit ?? 200, 500)}
  `)).rows as unknown as StopRow[]
  const out: PartnerStop[] = []
  for (const r of rows) {
    const state = partnerTripState({ status: r.status, asked: r.asked, declineReason: r.decline_reason }, { status: r.booking_status, cancelReason: r.cancel_reason })
    if (!state) continue
    out.push({
      lineId: r.id,
      code: r.code,
      host: r.host,
      label: r.label,
      onDate: r.on_date,
      startTime: r.start_time ?? '',
      units: r.units,
      unitLabel: r.unit_label,
      unitNetPesewas: r.unit_net_pesewas,
      ratesVary: r.net_pesewas != null,
      toPartnerPesewas: toPartnerPesewas(r.units, r.unit_net_pesewas, r.net_pesewas),
      bookingMode: r.booking_mode,
      asked: r.asked,
      partnerDueAt: r.partner_due_at ? new Date(r.partner_due_at).toISOString() : null,
      answeredAt: r.answered_at ? new Date(r.answered_at).toISOString() : null,
      state,
      surprise: !!r.surprise,
      // The flight goes with the guest's details: not after the 30 days partners keep them for (privacy notice)
      arrival: r.arrival && r.on_date >= plusDays(today(), -30) ? r.arrival : null
    })
  }
  return out
}

/** Payouts to it as another host's partner: what a host is paid for its own stops is on its own Payouts (#730) */
const asPartner = (partnerId: string) => and(eq(payout.partnerOrganizationId, partnerId), ne(payout.organizationId, partnerId))!

/**
 * Payouts not paid yet, across every host the partner supplies (D124), and,
 * when it is also an affiliate, its affiliate payouts (#648, D284; null when
 * it isn't one). What they'll receive: due less withholding tax (D216), as
 * Your money shows.
 */
async function unpaid(partnerId: string) {
  const db = getAdminDB()
  const open = async (whose: SQL) => (await db.select({ amountPesewas: payout.amountPesewas, withheldPesewas: payout.withheldPesewas, splitPesewas: payout.splitPesewas })
    .from(payout).where(and(whose, inArray(payout.status, ['owed', 'sending', 'awaiting_otp', 'failed'])))).reduce((n, r) => n + r.amountPesewas - r.withheldPesewas - r.splitPesewas, 0)
  const ids = (await db.select({ id: affiliate.id }).from(affiliate).where(eq(affiliate.partnerOrganizationId, partnerId))).map(a => a.id)
  const [owedPesewas, affiliateOwedPesewas] = await Promise.all([open(asPartner(partnerId)), ids.length ? open(inArray(payout.affiliateId, ids)) : null])
  return { owedPesewas, affiliateOwedPesewas }
}

/** Home: what to answer first, then the next 7 days, then what they're owed */
export async function partnerHome(partnerId: string, now = new Date()) {
  const d = today(now)
  const [asks, week, owed] = await Promise.all([
    partnerStops(partnerId, { askedOnly: true, limit: 100 }),
    partnerStops(partnerId, { from: d, to: plusDays(d, 6), limit: 100 }),
    unpaid(partnerId)
  ])
  asks.sort((a, b) => (a.partnerDueAt ?? '').localeCompare(b.partnerDueAt ?? ''))
  return { asks, comingUp: week.filter(s => s.state === 'booked' || s.state === 'said_yes'), ...owed }
}

/** Trips: from today on, or before today, newest first */
export function partnerTrips(partnerId: string, when: 'upcoming' | 'past', now = new Date()) {
  const d = today(now)
  return when === 'upcoming'
    ? partnerStops(partnerId, { from: d, limit: 300 })
    : partnerStops(partnerId, { to: plusDays(d, -1), order: 'desc', limit: 100 })
}

/**
 * Their payouts from every host, newest first, and the months each host has a
 * statement for. When the partner is also an affiliate (#610, D228), its
 * affiliate payouts come apart from its partner payouts, with their own
 * owed total, earnings still waiting for a payout, and statements.
 */
export async function partnerMoney(partnerId: string) {
  const db = getAdminDB()
  const payouts = await db.select({
    id: payout.id,
    code: payout.code,
    host: organization.name,
    status: payout.status,
    amountPesewas: payout.amountPesewas,
    /** Withholding tax held back for GRA (#549, D216): they're sent amount - withheld */
    whtRateBp: payout.whtRateBp,
    withheldPesewas: payout.withheldPesewas,
    /** Theirs already, from checkout (#67) */
    splitPesewas: payout.splitPesewas,
    method: payout.method,
    reference: payout.reference,
    paidAt: payout.paidAt,
    createdAt: payout.createdAt,
    stops: sql<number>`(select count(*)::int from payout_item i where i.payout_id = ${payout.id})`
  }).from(payout).innerJoin(organization, eq(organization.id, payout.organizationId))
    .where(asPartner(partnerId)).orderBy(desc(payout.createdAt)).limit(60)
  const months = (await db.execute(sql`
    select distinct p.organization_id as host_id, o.name as host, to_char(i.on_date, 'YYYY-MM') as month
    from payout_item i join payout p on p.id = i.payout_id join organization o on o.id = p.organization_id
    where p.partner_organization_id = ${partnerId}::uuid and p.organization_id <> ${partnerId}::uuid
    order by month desc, host limit 60
  `)).rows as Array<{ host_id: string, host: string, month: string }>
  const shape = <T extends { reference: string | null, status: string, paidAt: Date | null, createdAt: Date }>(p: T) =>
    // The mobile-money reference is shown once paid, so the partner can match it to their statement; nothing else about how
    ({ ...p, reference: p.status === 'paid' ? p.reference : null, paidAt: p.paidAt ? p.paidAt.toISOString() : null, createdAt: p.createdAt.toISOString() })
  const aff = await affiliateMoney(partnerId)
  // Paid when guests paid and on no payout yet (#67, D290): never Paystack's reference or our notes
  const atCheckout = (await openShares({ partnerId })).filter(s => s.state !== 'unclear').map(s => ({ id: s.id, bookingCode: s.bookingCode, label: s.label, onDate: s.onDate, leftPesewas: s.leftPesewas, state: s.state }))
  return {
    // What they'll be sent: due less withholding tax (#549, D216) and what they had at checkout (#67)
    owedPesewas: payouts.filter(p => p.status !== 'paid').reduce((n, p) => n + p.amountPesewas - p.withheldPesewas - p.splitPesewas, 0),
    payouts: payouts.map(shape),
    atCheckout,
    statements: months.map(m => ({ hostId: m.host_id, host: m.host, month: m.month })),
    // Only when an affiliate is this organisation (#610); null for every other partner, so the page shows no such section
    affiliate: aff
  }
}

/**
 * The partner's own affiliate side (#610, D228): payouts to an affiliate that
 * is this organisation, apart from its partner payouts, the earnings not yet
 * on a payout, and the months with a statement per host (the host's
 * affiliate statement, `affiliateStatement()`). Null when it isn't one.
 * Earnings marked paid by hand in System (this month's, D228) are on no
 * payout: they come as they were paid, one row per payment (#648).
 */
async function affiliateMoney(partnerId: string) {
  const db = getAdminDB()
  const ids = (await db.select({ id: affiliate.id }).from(affiliate).where(eq(affiliate.partnerOrganizationId, partnerId))).map(a => a.id)
  if (!ids.length) return null
  const payouts = await db.select({
    id: payout.id,
    code: payout.code,
    host: organization.name,
    status: payout.status,
    amountPesewas: payout.amountPesewas,
    whtRateBp: payout.whtRateBp,
    withheldPesewas: payout.withheldPesewas,
    method: payout.method,
    reference: payout.reference,
    paidAt: payout.paidAt,
    createdAt: payout.createdAt,
    stops: sql<number>`(select count(*)::int from affiliate_earning e where e.payout_id = ${payout.id})`
  }).from(payout).innerJoin(organization, eq(organization.id, payout.organizationId))
    .where(inArray(payout.affiliateId, ids)).orderBy(desc(payout.createdAt)).limit(60)
  const waiting = (await db.execute(sql`
    select coalesce(sum(e.amount_pesewas), 0)::int as n
    from affiliate_earning e where e.affiliate_id in (select id from affiliate where partner_organization_id = ${partnerId}::uuid) and e.status = 'owed' and e.payout_id is null`)).rows as Array<{ n: number }>
  const byHand = (await db.execute(sql`
    select e.paid_at, e.reference, count(*)::int as bookings, sum(e.amount_pesewas)::int as amount, sum(e.withheld_pesewas)::int as withheld,
      string_agg(distinct o.name, ', ' order by o.name) as host
    from affiliate_earning e join booking b on b.id = e.booking_id join organization o on o.id = b.organization_id
    where e.affiliate_id in (select id from affiliate where partner_organization_id = ${partnerId}::uuid) and e.status = 'paid' and e.payout_id is null
    group by e.reference, e.paid_at order by e.paid_at desc nulls last limit 60
  `)).rows as Array<{ paid_at: Date | string | null, reference: string | null, bookings: number, amount: number, withheld: number, host: string }>
  const months = (await db.execute(sql`
    select distinct b.organization_id as host_id, o.name as host, e.affiliate_id, to_char(e.on_date, 'YYYY-MM') as month
    from affiliate_earning e join booking b on b.id = e.booking_id join organization o on o.id = b.organization_id
    where e.affiliate_id in (select id from affiliate where partner_organization_id = ${partnerId}::uuid)
    order by month desc, host limit 60
  `)).rows as Array<{ host_id: string, host: string, affiliate_id: string, month: string }>
  return {
    owedPesewas: payouts.filter(p => p.status !== 'paid').reduce((n, p) => n + p.amountPesewas - p.withheldPesewas, 0),
    /** Earned on completed trips but not on a payout yet: they join once their month has ended and the total reaches the smallest monthly payout (D228) */
    waitingPesewas: Number(waiting[0]?.n ?? 0),
    payouts: payouts.map(p => ({ ...p, reference: p.status === 'paid' ? p.reference : null, paidAt: p.paidAt ? p.paidAt.toISOString() : null, createdAt: p.createdAt.toISOString() })),
    /** Paid outside the payout list, before the month ended (D228) */
    paidByHand: byHand.map(r => ({ paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null, reference: r.reference, bookings: Number(r.bookings), amountPesewas: Number(r.amount), withheldPesewas: Number(r.withheld), host: r.host })),
    statements: months.map(m => ({ hostId: m.host_id, host: m.host, affiliateId: m.affiliate_id, month: m.month }))
  }
}

/** An affiliate id is this partner's own (404 otherwise), so a partner never reads another affiliate's statement */
export async function ownAffiliate(partnerId: string, affiliateId: string) {
  const [a] = await getAdminDB().select({ id: affiliate.id }).from(affiliate).where(and(eq(affiliate.id, affiliateId), eq(affiliate.partnerOrganizationId, partnerId))).limit(1)
  return Boolean(a)
}

/** The line the partner may answer: theirs, still asked, on a paid booking waiting for its partners (404 or 409 otherwise) */
export async function partnerLine(partnerId: string, lineId: string) {
  const [r] = (await getAdminDB().execute(sql`
    select l.id, l.product_slug, l.status, b.code, b.status as booking_status, b.organization_id
    from booking_line l join booking b on b.id = l.booking_id
    where l.id = ${lineId}::uuid and l.supplier_organization_id = ${partnerId}::uuid and b.organization_id <> ${partnerId}::uuid
  `)).rows as Array<{ id: string, product_slug: string, status: string, code: string, booking_status: string, organization_id: string }>
  return r ?? null
}

/**
 * A partner's own answer to one of their stops (#64, D168), from their Home
 * or a tap in WhatsApp (#507, D301): the same rules either way. Their stop,
 * still asked, on a paid booking; a no carries its reason, and the caller has
 * already had it confirmed. `answerLine()` checks it all again under the lock.
 */
export async function answerAsPartner(partnerId: string, lineId: string, a: { answer: 'accept' } | { answer: 'decline', reason: PartnerReason }, by: { userId?: string, via?: 'whatsapp' }) {
  const line = await partnerLine(partnerId, lineId)
  if (!line) throw new BookingError(404, 'Not found')
  if (line.status !== 'requested') throw new BookingError(409, `This stop was already answered (${line.status}).`)
  if (line.booking_status !== 'awaiting_partner') throw new BookingError(409, line.booking_status === 'awaiting_payment' ? 'The guest hasn\'t paid for this yet, so there is nothing to answer.' : `The booking is ${line.booking_status}; there is nothing to answer.`)
  const out = await answerLine(line.code, line.product_slug, a.answer, { userId: by.userId, via: by.via, supplierOrganizationId: partnerId, lineId, partnerReason: a.answer === 'decline' ? a.reason : undefined })
  return { ...out, code: line.code }
}

/**
 * Tells partners about asks whose clock has started (D168): every minute,
 * asked lines on bookings waiting for their partners that haven't been told.
 * Each is claimed before it is sent, so a line is told once even when two
 * servers run the job. One email to the partner's owners and admins, and one
 * WhatsApp message to their business number while it is on (#43), else a
 * text, all through the outbox (D88), with
 * no guest details. Nothing to send to, or messages not set up: audited as
 * not sent; Today still lists the ask for staff (D104).
 */
export async function notifyPartnerAsks(now = new Date()) {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select l.id, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, l.unit_net_pesewas, l.net_pesewas, l.partner_due_at, l.product_slug,
      b.id as booking_id, b.code, exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise, p.id as partner_id, p.slug as partner_slug, p.name as partner_name
    from booking_line l
    join booking b on b.id = l.booking_id
    join organization p on p.id = l.supplier_organization_id
    where l.status = 'requested' and l.partner_due_at is not null and l.partner_due_at > now() and l.partner_notified_at is null
      and b.status = 'awaiting_partner' and l.supplier_organization_id <> b.organization_id and p.is_partner
    order by l.partner_due_at limit 50
  `)).rows as unknown as AskRow[]
  const told: string[] = []
  const s = receiptSettings()
  for (const r of rows) {
    const [claimed] = (await db.execute(sql`update booking_line set partner_notified_at = now() where id = ${r.id}::uuid and partner_notified_at is null returning id`)).rows
    if (!claimed) continue
    const msg = askNotice({
      partnerName: r.partner_name,
      code: r.code,
      label: r.label,
      onDate: r.on_date,
      startTime: r.start_time ?? '',
      units: r.units,
      unitLabel: r.unit_label,
      toPartnerPesewas: toPartnerPesewas(r.units, r.unit_net_pesewas, r.net_pesewas),
      dueAt: r.partner_due_at,
      // To answer works for every partner, and is the right page when the partner is a host too (D169)
      link: `${s.base}/admin/${r.partner_slug}/partner`,
      brand: s.brand,
      surprise: !!r.surprise
    }, now)
    const result: Record<string, string> = {}
    const emails = (await db.select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId))
      .where(and(eq(member.organizationId, r.partner_id), inArray(member.role, ['owner', 'admin'])))).map(e => e.email).filter(Boolean)
    if (!emails.length) result.email = 'no_address'
    else if (s.missing.length) result.email = 'not_configured'
    else {
      const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to: emails, subject: msg.subject, text: msg.text }, { idempotencyKey: `partner-ask-${r.id}` })
        .catch((err: Error) => ({ data: null, error: { name: 'thrown', message: err.message } }))
      result.email = res.error ? ((res.error as { name?: string }).name === 'missing_api_key' ? 'not_configured' : `failed: ${safeSubject(String(res.error.message)).slice(0, 80)}`) : res.data?.id === 'outbox' ? 'held' : 'sent'
    }
    const [profile] = await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, r.partner_id)).limit(1)
    if (!profile?.phone) result.sms = 'no_address'
    else {
      // WhatsApp first while it is on (#43), with Yes and No to tap (#507); a text when it doesn't get there, as before
      const words = gsmText(msg.sms)
      const ask = askTemplate({ lineId: r.id, code: r.code, label: r.label, onDate: r.on_date, startTime: r.start_time ?? '', units: r.units, unitLabel: r.unit_label, toPartnerPesewas: toPartnerPesewas(r.units, r.unit_net_pesewas), surprise: !!r.surprise, slug: r.partner_slug }, r.partner_due_at, now)
      const wa = await sendTemplate({ bookingId: r.booking_id, code: r.code, audience: 'partner', kind: 'partner_ask', subject: r.id, lineId: r.id }, profile.phone, ask, words)
        .catch((err: Error) => ({ outcome: 'failed' as const, error: safeSubject(err.message) }))
      if (wa.outcome !== 'skipped') result.whatsapp = wa.outcome === 'unclear' ? 'sent' : wa.outcome
      if (!reachedBy(wa.outcome)) {
        const sms = await sendSms(profile.phone, words, `Ask for ${r.code}`)
        // An unclear answer counts as sent: a second text is worse than a missing one
        result.sms = sms.status === 'unclear' ? 'sent' : sms.status
      }
    }
    const reached = Object.values(result).some(v => v === 'sent' || v === 'held')
    await logAuditEvent({ category: 'booking', action: 'partner.ask_told', targetType: 'booking', targetId: r.code, status: reached ? 'success' : 'failure', details: JSON.stringify({ product: r.product_slug, partner: r.partner_slug, ...result }) })
    told.push(`${r.code} ${r.product_slug}: ${Object.entries(result).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  }
  return told
}
