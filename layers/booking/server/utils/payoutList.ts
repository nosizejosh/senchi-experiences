import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { withholdingOn, type TaxSettings } from '../../../catalogue/shared/utils/tax'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { organization, partnerProfile, payout, payoutItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { safeSubject } from '~~/server/utils/outbox'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import { raiseAttention } from './attention'
import { payeeYear } from './payeeYear'
import { accraDate, listWeek, owedFor } from '../../shared/utils/payouts'
import type { PartnerTier } from '../../../catalogue/shared/utils/cancellation'

/**
 * The payout list (#46, D124). Each Monday the job adds to each partner's
 * open payout everything owed that isn't on a payout yet, stops delivered up
 * to last Sunday (a build later in the week takes them up to yesterday):
 * stops delivered (the trip day has passed on a standing booking) and what
 * the partner keeps of a guest's late cancellation (D9, D84). Paid by hand
 * with the mobile-money reference, or by Paystack transfer behind
 * NUXT_PAYOUTS_ENABLED (D12) with the OTP Paystack sends Josh (D25).
 * Amounts come only from here, never from a request.
 */

export const PAYOUT_QUEUE = 'payouts.build'

interface Candidate {
  lineId: string
  organizationId: string
  partnerId: string
  kind: 'delivered' | 'late_cancel'
  bookingCode: string
  label: string
  onDate: string
  units: number
  unitNetPesewas: number | null
  rateFromToday: boolean
  cancelledOn: string | null
  partnerTerms: PartnerTier[] | null
}

/**
 * Stops owed to a partner, not on any payout yet. A delivered stop: a
 * standing line of a confirmed, balance-due, paid or completed booking whose
 * day is `upTo` or before. A late cancellation, as soon as it happens: a
 * guest-cancelled booking that had money in, on a stop its partner had committed to (an
 * instant stop, or one they said yes to, D84). Lines booked before #46 carry
 * no rate: today's product rate is used and flagged.
 */
async function candidates(orgId: string | null, upTo: string): Promise<Candidate[]> {
  const r = await getAdminDB().execute(sql`
    select l.id as line_id, l.organization_id, l.supplier_organization_id as partner_id, b.code, l.label, l.on_date::text as on_date,
      coalesce(l.units, 0) as units, l.unit_net_pesewas, l.partner_terms,
      case when b.status = 'cancelled' then 'late_cancel' else 'delivered' end as kind,
      to_char(b.cancelled_at at time zone 'UTC', 'YYYY-MM-DD') as cancelled_on,
      case when coalesce(pa.rate_basis, 'net_rate') = 'commission'
        then p.guest_price_pesewas - round(p.guest_price_pesewas * coalesce(p.commission_percent, pa.commission_percent, 0) / 100.0)
        else p.net_rate_pesewas end as today_net,
      coalesce(p.partner_cancellation, pa.cancellation_scale) as today_terms
    from booking_line l
    join booking b on b.id = l.booking_id
    left join product p on p.id = l.product_id
    left join partnership pa on pa.id = p.partnership_id
    where l.supplier_organization_id is not null
      and l.supplier_organization_id <> l.organization_id
      and not exists (select 1 from payout_item i where i.booking_line_id = l.id)
      and (${orgId}::uuid is null or l.organization_id = ${orgId}::uuid)
      and (
        (b.status in ('confirmed', 'balance_due', 'paid', 'completed') and l.status in ('held', 'accepted', 'quoted') and l.on_date <= ${upTo}::date)
        or (b.status = 'cancelled' and b.cancel_reason = 'guest'
          and l.status = 'cancelled' and l.decline_reason is null and (not l.asked or l.answered_at is not null) and l.amount_pesewas is not null
          and exists (select 1 from payment pm where pm.booking_id = b.id and pm.status = 'success'))
      )
    order by l.on_date, b.code`)
  return (r.rows as Record<string, unknown>[]).map((x) => {
    const own = x.unit_net_pesewas == null ? null : Number(x.unit_net_pesewas)
    const today = x.today_net == null ? null : Number(x.today_net)
    return {
      lineId: String(x.line_id),
      organizationId: String(x.organization_id),
      partnerId: String(x.partner_id),
      kind: x.kind as Candidate['kind'],
      bookingCode: String(x.code),
      label: String(x.label),
      onDate: String(x.on_date),
      units: Number(x.units),
      unitNetPesewas: own ?? today,
      rateFromToday: own == null && today != null,
      cancelledOn: x.cancelled_on ? String(x.cancelled_on) : null,
      partnerTerms: (x.partner_terms ?? x.today_terms ?? null) as PartnerTier[] | null
    }
  })
}

/** Stops owed that have no rate at all (no copy, no product rate): Josh sets the rate, then they join the list */
export async function stopsWithoutRate(orgId: string, upTo = listWeek(accraDate()).upTo) {
  return (await candidates(orgId, upTo)).filter(c => c.unitNetPesewas == null)
    .map(c => ({ bookingCode: c.bookingCode, label: c.label, onDate: c.onDate, partnerId: c.partnerId }))
}

/**
 * Builds the list (the Monday job, or "Build the list now"): each owed stop
 * joins its partner's open payout, or a new one for this week. One build at
 * a time; a stop is paid once (unique line). Returns what changed.
 */
export async function buildPayouts(opts: { orgId?: string | null, today?: string, by?: string | null } = {}) {
  const { weekOf, upTo } = listWeek(opts.today ?? accraDate())
  const db = getAdminDB()
  return await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
    // Withholding tax (#549, D216): worked out on what's due each time the list is built, until the payout is paid
    const wht = (await getTaxSettings()).settings.withholding
    const found = await candidates(opts.orgId ?? null, upTo)
    const groups = new Map<string, { org: string, partner: string, items: (Candidate & { amountPesewas: number, keepsPercent: number })[] }>()
    let noRate = 0
    for (const c of found) {
      const owed = owedFor(c.kind, c)
      if (!owed) {
        noRate++
        continue
      }
      // A cancellation with enough notice keeps nothing: it never goes on a list
      if (owed.amountPesewas === 0 && c.kind === 'late_cancel') continue
      const key = `${c.organizationId}:${c.partnerId}`
      if (!groups.has(key)) groups.set(key, { org: c.organizationId, partner: c.partnerId, items: [] })
      groups.get(key)!.items.push({ ...c, ...owed })
    }
    const touched: string[] = []
    for (const g of groups.values()) {
      let [open] = await tx.select({ id: payout.id, code: payout.code }).from(payout)
        .where(and(eq(payout.organizationId, g.org), eq(payout.partnerOrganizationId, g.partner), eq(payout.status, 'owed'))).for('update').limit(1)
      if (!open) {
        const [{ n }] = (await tx.execute(sql`select count(*)::int as n from payout where week_of = ${weekOf}::date`)).rows as { n: number }[]
        const code = `PO-${weekOf.replaceAll('-', '')}-${String(n + 1).padStart(2, '0')}`
        ;[open] = await tx.insert(payout).values({ organizationId: g.org, partnerOrganizationId: g.partner, code, weekOf }).returning({ id: payout.id, code: payout.code })
      }
      await tx.insert(payoutItem).values(g.items.map(i => ({
        organizationId: g.org,
        payoutId: open!.id,
        bookingLineId: i.lineId,
        kind: i.kind,
        bookingCode: i.bookingCode,
        label: i.label,
        onDate: i.onDate,
        units: i.units,
        unitNetPesewas: i.unitNetPesewas!,
        keepsPercent: i.keepsPercent,
        amountPesewas: i.amountPesewas,
        rateFromToday: i.rateFromToday
      }))).onConflictDoNothing({ target: payoutItem.bookingLineId })
      await tx.update(payout).set({ amountPesewas: sql`(select coalesce(sum(amount_pesewas), 0) from payout_item where payout_id = ${open!.id})` }).where(eq(payout.id, open!.id))
      touched.push(open!.code)
    }
    // Every owed payout, not only those with new stops (D216): a change of settings or a partner's kind applies at the next build
    const owedNow = await tx.select({ id: payout.id, partner: payout.partnerOrganizationId }).from(payout)
      .where(and(eq(payout.status, 'owed'), opts.orgId ? eq(payout.organizationId, opts.orgId) : sql`true`))
    for (const o of owedNow) await withholdOn(tx, o.id, o.partner, wht)
    const added = [...groups.values()].reduce((n, g) => n + g.items.length, 0)
    if (added) {
      await logAuditEvent({ userId: opts.by ?? undefined, category: 'payment', action: 'payout.list_built', targetType: 'payout', targetId: weekOf, details: JSON.stringify({ weekOf, upTo, payouts: touched, stops: added, noRate }) })
    }
    return { weekOf, upTo, payouts: touched, stops: added, noRate }
  })
}

/**
 * Withholding tax on an owed payout (#549, D216): the partner's kind (services
 * unless set), their rate once this year's payments to them pass the
 * threshold, rounded down. 82Brands is the payer for every host, so the year
 * counts every host's paid payouts to that partner, and its paid affiliate
 * earnings when it is an affiliate too (#568, D225).
 */
async function withholdOn(tx: Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0], payoutId: string, partnerId: string, w: TaxSettings['withholding']) {
  const [row] = (await tx.execute(sql`select p.amount_pesewas from payout p where p.id = ${payoutId}::uuid and p.status = 'owed'`)).rows as Array<{ amount_pesewas: number }>
  if (!row) return
  // The year so far: this partner's other paid payouts and, if it is an affiliate too, its paid earnings (#568, D225)
  const r = withholdingOn(row.amount_pesewas, { partnerId }, await payeeYear(tx, { partnerId }, payoutId), w)
  await tx.update(payout).set({ whtKind: r.kind === 'individual' ? 'services' : r.kind, whtRateBp: r.rateBp, withheldPesewas: r.withheldPesewas }).where(eq(payout.id, payoutId))
}

/**
 * Works out withholding again on a partner's owed payouts (D225), inside a
 * transaction that holds the payout list's lock: after the partner's affiliate
 * earnings are paid, so the year they pass the threshold reaches its payouts
 * before anyone pays them (Mark paid and Pay now check the amount shown).
 */
export async function rewithholdPartner(tx: Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0], partnerId: string) {
  const wht = (await getTaxSettings()).settings.withholding
  const owed = await tx.select({ id: payout.id }).from(payout).where(and(eq(payout.partnerOrganizationId, partnerId), eq(payout.status, 'owed')))
  for (const o of owed) await withholdOn(tx, o.id, partnerId, wht)
}

/** A host's payouts, open and failed first, then the latest paid, with their partner and whether pay now can reach them */
export async function listPayouts(orgId: string) {
  const db = getAdminDB()
  const rows = await db.select({
    id: payout.id,
    code: payout.code,
    weekOf: payout.weekOf,
    status: payout.status,
    amountPesewas: payout.amountPesewas,
    /** Withholding tax (D216): the rate, what's held back, and what the partner gets */
    whtKind: payout.whtKind,
    whtRateBp: payout.whtRateBp,
    withheldPesewas: payout.withheldPesewas,
    method: payout.method,
    reference: payout.reference,
    failure: payout.failure,
    paidAt: payout.paidAt,
    partnerId: payout.partnerOrganizationId,
    partner: organization.name,
    canTransfer: sql<boolean>`${partnerProfile.payoutRecipientRef} is not null`,
    stops: sql<number>`(select count(*)::int from payout_item i where i.payout_id = ${payout.id})`,
    oldestOn: sql<string | null>`(select min(on_date)::text from payout_item i where i.payout_id = ${payout.id})`
  }).from(payout)
    .innerJoin(organization, eq(organization.id, payout.partnerOrganizationId))
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, payout.partnerOrganizationId))
    .where(eq(payout.organizationId, orgId))
    .orderBy(sql`case when ${payout.status} = 'paid' then 1 else 0 end`, desc(payout.weekOf), payout.code)
    .limit(200)
  return rows.map(r => ({ ...r, canTransfer: Boolean(r.canTransfer), stops: Number(r.stops) }))
}

/** One payout's stops, for the page; another host's payout is not found */
export async function payoutItems(orgId: string, payoutId: string) {
  await oneOf(orgId, payoutId)
  return await getAdminDB().select({
    kind: payoutItem.kind,
    bookingCode: payoutItem.bookingCode,
    label: payoutItem.label,
    onDate: payoutItem.onDate,
    units: payoutItem.units,
    unitNetPesewas: payoutItem.unitNetPesewas,
    keepsPercent: payoutItem.keepsPercent,
    amountPesewas: payoutItem.amountPesewas,
    rateFromToday: payoutItem.rateFromToday
  }).from(payoutItem).where(and(eq(payoutItem.organizationId, orgId), eq(payoutItem.payoutId, payoutId))).orderBy(payoutItem.onDate, payoutItem.bookingCode)
}

/** D12's safety limit for one transfer: GH₵20,000. Above it, pay by hand (or in parts by hand) */
export const TRANSFER_CAP_PESEWAS = 2_000_000

export class PayoutError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) { super(message) }
}

/** The payout, if it is this host's (404 otherwise, before anything else is said about it) */
export async function oneOf(orgId: string, id: string) {
  const [p] = await getAdminDB().select().from(payout).where(and(eq(payout.id, id), eq(payout.organizationId, orgId))).limit(1)
  if (!p) throw new PayoutError(404, 'Payout not found')
  return p
}

/**
 * Marks a payout paid by hand (#46): Josh sent the mobile money himself and
 * types its reference. Only an owed or failed payout, and only the amount he
 * was shown (409 if the list changed since).
 */
export async function markPaid(orgId: string, id: string, o: { reference: string, expectPesewas: number, by: string }) {
  const p = await oneOf(orgId, id)
  const [done] = await getAdminDB().update(payout).set({ status: 'paid', method: 'manual', reference: o.reference, paidAt: new Date(), paidBy: o.by, failure: null })
    .where(and(eq(payout.id, id), inArray(payout.status, ['owed', 'failed']), sql`${payout.amountPesewas} - ${payout.withheldPesewas} = ${o.expectPesewas}`, sql`${payout.amountPesewas} > 0`))
    .returning({ code: payout.code })
  if (!done) {
    throw new PayoutError(409, p.status === 'paid' ? 'This payout is already paid.' : p.amountPesewas - p.withheldPesewas !== o.expectPesewas ? 'The amount changed since you opened the list. Look again before marking it paid.' : `A payout that is ${p.status.replace('_', ' ')} can't be marked paid by hand.`)
  }
  await logAuditEvent({ userId: o.by, category: 'payment', action: 'payout.marked_paid', targetType: 'payout', targetId: p.code, details: JSON.stringify({ amountPesewas: p.amountPesewas, withheldPesewas: p.withheldPesewas, sentPesewas: p.amountPesewas - p.withheldPesewas, reference: o.reference }) })
  return { code: p.code, status: 'paid' as const }
}

/**
 * Pay now (#46): sends the payout by Paystack transfer to the partner's
 * registered mobile-money recipient. Claimed first, so two clicks can't send
 * twice. Paystack holds it for the OTP it texts Josh (D25); the webhook or a
 * check marks it paid. No clear answer leaves it `sending`, to be checked,
 * never sent again blind.
 */
export async function sendPayout(orgId: string, id: string, o: { expectPesewas: number, by: string }) {
  const service = usePayoutService()
  if (!service.enabled) throw new PayoutError(409, 'Payouts are switched off (NUXT_PAYOUTS_ENABLED). Pay by mobile money and mark it paid.')
  const p = await oneOf(orgId, id)
  if (p.amountPesewas - p.withheldPesewas > TRANSFER_CAP_PESEWAS) throw new PayoutError(409, 'Pay now stops at GH₵20,000 a transfer (D12). Pay this one by mobile money and mark it paid.')
  const [profile] = await getAdminDB().select({ ref: partnerProfile.payoutRecipientRef, name: organization.name }).from(organization)
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id)).where(eq(organization.id, p.partnerOrganizationId)).limit(1)
  if (!profile?.ref) throw new PayoutError(409, 'This partner has no mobile-money account registered for transfers yet.')
  // Paystack's reference for this attempt: a new one after a failure, the same one if it is checked again
  const reference = service.generateReference('GH', p.code)
  const [claimed] = await getAdminDB().update(payout).set({ status: 'sending', method: 'paystack', reference, transferCode: null, failure: null, paidBy: o.by, sentAt: new Date() })
    .where(and(eq(payout.id, id), inArray(payout.status, ['owed', 'failed']), sql`${payout.amountPesewas} - ${payout.withheldPesewas} = ${o.expectPesewas}`, sql`${payout.amountPesewas} > 0`))
    .returning({ id: payout.id })
  if (!claimed) throw new PayoutError(409, p.amountPesewas - p.withheldPesewas !== o.expectPesewas ? 'The amount changed since you opened the list. Look again before paying.' : `This payout is ${p.status.replace('_', ' ')}; it can't be sent now.`)
  // The partner gets what's due less withholding tax (D216); the rest is kept for GRA
  const r = await service.disburse({ recipientCode: profile.ref, amountPesewas: p.amountPesewas - p.withheldPesewas, currency: 'GHS', reference, reason: `Senchi payout ${p.code}`, country: 'GH', phone: '', network: '', recipientName: profile.name })
  let status: 'sending' | 'awaiting_otp' | 'failed'
  let failure: string | null = null
  if (r.success) status = r.status === 'otp' ? 'awaiting_otp' : 'sending'
  else if (r.unclear) {
    status = 'sending'
    failure = `No clear answer from Paystack (${safeSubject(r.error ?? 'no reply')}). Check it before anything else.`
  }
  else {
    status = 'failed'
    failure = `Paystack said no: ${safeSubject(r.error ?? 'no reason given')}`
  }
  // Only while it is still this attempt, still sending: a notice or a check that settled it first wins
  await getAdminDB().update(payout).set({ status, transferCode: r.providerTxId, failure })
    .where(and(eq(payout.id, id), eq(payout.status, 'sending'), eq(payout.reference, reference)))
  await logAuditEvent({ userId: o.by, category: 'payment', action: 'payout.sent', targetType: 'payout', targetId: p.code, status: status === 'failed' ? 'failure' : 'pending', details: JSON.stringify({ amountPesewas: p.amountPesewas, reference, status, transferCode: r.providerTxId, failure }) })
  return { code: p.code, status, failure }
}

/** Approves a transfer Paystack holds for the OTP (D25); the code is never logged or stored */
export async function approvePayout(orgId: string, id: string, o: { otp?: string, resend?: boolean, by: string }) {
  const service = usePayoutService()
  const p = await oneOf(orgId, id)
  if (p.status !== 'awaiting_otp' || !p.transferCode) throw new PayoutError(409, 'This payout is not waiting for a code.')
  const r = o.resend ? await service.resendOtp('GH', p.transferCode) : await service.finalizeOtp('GH', p.transferCode, o.otp!)
  await logAuditEvent({ userId: o.by, category: 'payment', action: o.resend ? 'payout.otp_resent' : 'payout.otp_finalize', targetType: 'payout', targetId: p.code, status: r.success ? 'success' : 'failure', details: JSON.stringify({ status: r.status, error: r.error ? safeSubject(r.error) : undefined }) })
  if (!r.success) throw new PayoutError(r.status === 'disabled' ? 409 : 400, r.error ? safeSubject(r.error) : 'Paystack did not accept that code.')
  if (!o.resend) {
    await getAdminDB().update(payout).set({ status: 'sending' }).where(and(eq(payout.id, id), eq(payout.status, 'awaiting_otp')))
    // Paystack's answer is final often enough: look now rather than wait for the notice
    return await checkPayout(orgId, id, o.by)
  }
  return { code: p.code, status: p.status, failure: p.failure }
}

/**
 * Asks Paystack where a sent payout stands (the webhook, a check button, or
 * after the OTP) and records it: paid on success; failed (owed again) when it
 * failed or was reversed; otherwise unchanged. Only the server decides.
 */
export async function checkPayout(orgId: string | null, id: string, by: string | null = null) {
  const db = getAdminDB()
  const [p] = await db.select().from(payout).where(and(eq(payout.id, id), orgId ? eq(payout.organizationId, orgId) : sql`true`)).limit(1)
  if (!p) throw new PayoutError(404, 'Payout not found')
  if (p.method !== 'paystack' || !p.reference) throw new PayoutError(409, 'This payout was not sent by Paystack.')
  const t = await usePayoutService().verify('GH', p.reference)
  let next: { status: string, failure: string | null, paidAt?: Date } | null = null
  const payable = p.amountPesewas - p.withheldPesewas
  if (t.status === 'success' && t.amountPesewas === payable) next = { status: 'paid', failure: null, paidAt: new Date() }
  else if (t.status === 'success') next = { status: 'sending', failure: `Paystack sent ${t.amountPesewas} pesewas, not ${payable}. Look at it in Paystack.` }
  else if (t.status === 'failed' || t.status === 'reversed' || t.status === 'abandoned' || t.status === 'rejected') next = { status: 'failed', failure: `Paystack says the transfer ${t.status}. It is owed again.` }
  // Paystack has never heard of it: nothing went out, but only once the send has had 10 minutes to arrive (a slow send may still be on its way)
  else if (t.status === 'not_found' && p.status === 'sending' && p.sentAt && Date.now() - p.sentAt.getTime() > 10 * 60_000) next = { status: 'failed', failure: 'Paystack has no transfer with this reference: nothing went out. It is owed again.' }
  else if (t.status === 'otp' && p.status === 'sending') next = { status: 'awaiting_otp', failure: null }
  if (next && (next.status !== p.status || next.failure !== p.failure)) {
    // A reversal after it was paid makes it owed again; anything else only moves forward from sending or the code
    const from = next.status === 'failed' ? ['sending', 'awaiting_otp', 'paid'] : ['sending', 'awaiting_otp']
    const [moved] = await db.update(payout).set({ status: next.status, failure: next.failure, transferCode: t.transferCode ?? p.transferCode, ...(next.paidAt ? { paidAt: next.paidAt } : {}) })
      .where(and(eq(payout.id, p.id), inArray(payout.status, from))).returning({ status: payout.status })
    if (moved) {
      if (next.status === 'failed' || (next.status === 'sending' && next.failure)) {
        await raiseAttention({ kind: 'payout_problem', key: `payout_problem:${p.code}:${t.status}:${p.reference}`, reference: p.code, amountPesewas: p.amountPesewas, detail: next.failure ?? 'A payout transfer needs a look.' })
      }
      await logAuditEvent({ userId: by ?? undefined, category: 'payment', action: `payout.${next.status}`, targetType: 'payout', targetId: p.code, status: next.status === 'failed' ? 'failure' : 'success', details: JSON.stringify({ amountPesewas: p.amountPesewas, paystack: t.status, failure: next.failure }) })
      return { code: p.code, status: next.status, failure: next.failure }
    }
  }
  return { code: p.code, status: p.status, failure: p.failure }
}

/** Paystack's transfer notice (transfer.success, failed or reversed): checked with Paystack, never taken on its word */
export async function settleTransfer(reference: string | null, transferCode: string | null): Promise<string> {
  const db = getAdminDB()
  const [p] = await db.select({ id: payout.id, code: payout.code, method: payout.method, reference: payout.reference, amountPesewas: payout.amountPesewas }).from(payout)
    .where(reference ? eq(payout.reference, reference) : transferCode ? eq(payout.transferCode, transferCode) : sql`false`).limit(1)
  if (!p) {
    // One of our payout references that no payout carries now: a transfer from an earlier attempt. Paid twice? Josh looks
    if (reference?.startsWith('snch_po_')) {
      await raiseAttention({ kind: 'payout_problem', key: `payout_unknown:${reference}`, reference, detail: `Paystack sent a notice for payout transfer ${reference}, which no payout carries now (an earlier attempt). Check in Paystack whether the partner was paid twice.` })
      return 'payout reference matches no payout; raised'
    }
    return 'not ours'
  }
  if (p.method !== 'paystack' || p.reference !== reference) {
    await raiseAttention({ kind: 'payout_problem', key: `payout_hand:${reference ?? transferCode}`, reference: p.code, amountPesewas: p.amountPesewas, detail: `Paystack sent a notice for a transfer on ${p.code}, which is now marked paid by hand or sent again. Check in Paystack whether the partner was paid twice.` })
    return `payout ${p.code}: notice for an earlier transfer; raised`
  }
  const r = await checkPayout(null, p.id)
  return `payout ${r.code} ${r.status}`
}

/** Registers a partner's mobile money with Paystack for pay now (#46); the number goes to Paystack only, never stored or logged */
export async function registerRecipient(o: { hostId: string, partnerId: string, name: string, phone: string, network: string, by: string }) {
  const service = usePayoutService()
  if (!service.enabled) throw new PayoutError(409, 'Payouts are switched off (NUXT_PAYOUTS_ENABLED).')
  const db = getAdminDB()
  const [link] = (await db.execute(sql`select 1 from partnership where host_organization_id = ${o.hostId}::uuid and partner_organization_id = ${o.partnerId}::uuid`)).rows
  if (!link) throw new PayoutError(404, 'Not one of this host\'s partners')
  const [profile] = await db.select({ id: partnerProfile.id }).from(partnerProfile).where(eq(partnerProfile.organizationId, o.partnerId)).limit(1)
  if (!profile) throw new PayoutError(409, 'Add the partner\'s profile in the catalogue first.')
  let code: string
  try {
    code = (await service.createRecipient({ name: o.name, phone: o.phone, network: o.network, country: 'GH' })).recipientCode
  }
  catch (err) {
    throw new PayoutError(502, `Paystack refused the account: ${safeSubject((err as Error).message)}`)
  }
  await db.update(partnerProfile).set({ payoutMethod: 'mobile_money', payoutRecipientRef: code }).where(eq(partnerProfile.id, profile.id))
  await logAuditEvent({ userId: o.by, category: 'payment', action: 'payout.recipient_registered', targetType: 'organization', targetId: o.partnerId, details: JSON.stringify({ network: o.network }) })
  return { registered: true }
}

/**
 * A partner's statement for a month (#46, PRD Payouts): every stop on a
 * payout whose day falls in the month, with what was owed, which payout it
 * is on and when that was paid. Booking codes and stops only, no guest names.
 */
export async function partnerStatement(orgId: string, partnerId: string, range: { from: string, to: string }) {
  const db = getAdminDB()
  const [names] = (await db.execute(sql`select (select name from organization where id = ${orgId}::uuid) as host, (select name from organization where id = ${partnerId}::uuid) as partner`)).rows as { host: string | null, partner: string | null }[]
  const [link] = (await db.execute(sql`select 1 from partnership where host_organization_id = ${orgId}::uuid and partner_organization_id = ${partnerId}::uuid`)).rows
  if (!names?.partner || !link) throw new PayoutError(404, 'Not one of this host\'s partners')
  const rows = await db.select({
    onDate: payoutItem.onDate,
    bookingCode: payoutItem.bookingCode,
    label: payoutItem.label,
    kind: payoutItem.kind,
    units: payoutItem.units,
    unitNetPesewas: payoutItem.unitNetPesewas,
    keepsPercent: payoutItem.keepsPercent,
    amountPesewas: payoutItem.amountPesewas,
    payout: payout.code,
    status: payout.status,
    paidAt: payout.paidAt,
    method: payout.method,
    reference: payout.reference
  }).from(payoutItem).innerJoin(payout, eq(payout.id, payoutItem.payoutId))
    .where(and(eq(payoutItem.organizationId, orgId), eq(payout.partnerOrganizationId, partnerId), sql`${payoutItem.onDate} between ${range.from}::date and ${range.to}::date`))
    .orderBy(payoutItem.onDate, payoutItem.bookingCode)
  const owed = rows.reduce((n, r) => n + r.amountPesewas, 0)
  const paid = rows.filter(r => r.status === 'paid').reduce((n, r) => n + r.amountPesewas, 0)
  return {
    host: names.host ?? '',
    partner: names.partner,
    ...range,
    rows: rows.map(r => ({ ...r, paidOn: r.status === 'paid' && r.paidAt ? accraDate(r.paidAt) : null, method: r.status === 'paid' ? r.method : null, reference: r.status === 'paid' ? r.reference : null })),
    totals: { owedPesewas: owed, paidPesewas: paid, stillOwedPesewas: owed - paid },
    payouts: await statementPayouts([...new Set(rows.map(r => r.payout))])
  }
}

/** The payouts a statement's stops are on, with their withholding (#549, D216) */
async function statementPayouts(codes: string[]) {
  if (!codes.length) return []
  const rows = await getAdminDB().select({ code: payout.code, due: payout.amountPesewas, rate: payout.whtRateBp, withheld: payout.withheldPesewas, status: payout.status }).from(payout).where(inArray(payout.code, codes)).orderBy(payout.code)
  return rows.map(r => ({ code: r.code, duePesewas: r.due, whtRateBp: r.rate, withheldPesewas: r.withheld, sentPesewas: r.due - r.withheld, status: r.status }))
}

/** Pay-now transfers still `sending` 30 minutes after they were claimed: Josh looks (the five-minute payments sweep calls this) */
export async function sweepStuckPayouts() {
  const stuck = await getAdminDB().select({ code: payout.code, amountPesewas: payout.amountPesewas, reference: payout.reference }).from(payout)
    .where(and(eq(payout.status, 'sending'), sql`${payout.sentAt} < now() - interval '30 minutes'`)).limit(50)
  for (const s of stuck) {
    await raiseAttention({ kind: 'payout_problem', key: `payout_stuck:${s.reference}`, reference: s.code, amountPesewas: s.amountPesewas, detail: `Payout ${s.code} has been sending for over 30 minutes. Tap Check with Paystack on Back office → Payouts; don't pay it again by hand until Paystack says it failed.` })
  }
  return stuck.length
}
