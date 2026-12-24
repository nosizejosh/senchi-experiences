import { sql } from 'drizzle-orm'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { getRules } from '~~/server/utils/ruleSettings'
import { daysBefore as wholeDaysBefore, LAUNCH_TERMS, type RefundTier } from '../../../catalogue/shared/utils/cancellation'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import { HOST_PAY_RULES } from '../../shared/utils/hostPayRules'
import { hostStops, termsKept, type HostPayBooking, type HostPayLine, type HostStopPay } from '../../shared/utils/hostPay'

/**
 * A host's own stops for the payout list (#730, D328): what is owed now, and
 * what still waits. Read from the bookings every time, never from a request,
 * so the list, and the check just before money goes, are the same sums.
 *
 * Fixed blocks (D328), no setting reaches them:
 * - nothing while payouts are switched off (`NUXT_PAYOUTS_ENABLED`);
 * - never 82Brands itself;
 * - a stop counts only when the guest has paid the whole booking and nothing of
 *   it has gone back, or is on its way; a stay only once its guests have left;
 * - a late cancellation counts only what was kept, and only once every refund
 *   of it has been sent.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export interface OwnStop extends HostStopPay {
  organizationId: string
  kind: 'delivered' | 'late_cancel'
  bookingCode: string
  label: string
  onDate: string
  units: number
}
export interface WaitingStop { bookingCode: string, label: string, onDate: string, why: 'not_paid_up' | 'refund_open' }

/** The hosts 82Brands pays from the list, all or one: payouts on, not 82Brands itself, and not paid another way */
export async function paidHosts(db: Tx | Db, orgId: string | null): Promise<string[]> {
  if (!usePayoutService().enabled) return []
  const hosts = (await db.execute(sql`select id from organization where is_host and not is_platform and (${orgId}::uuid is null or id = ${orgId}::uuid)`)).rows as { id: string }[]
  const out: string[] = []
  for (const h of hosts) if ((await getRules(HOST_PAY_RULES, { fresh: true, host: h.id })).settings.payOwn === 'on') out.push(h.id)
  return out
}

export const paysOwnStops = async (db: Tx | Db, orgId: string) => (await paidHosts(db, orgId)).length === 1

interface Row {
  id: string
  organization_id: string
  code: string
  status: string
  on_date: string
  nights: number | null
  total_pesewas: number | null
  in_stay_pesewas: number
  discount_pesewas: number
  founding: boolean
  tax_terms: unknown
  policy: { refundTiers?: RefundTier[] | null } | null
  launch_terms: RefundTier[] | null
  cancelled_on: string | null
  on_credit: boolean
  held: number
  lines: Array<{ id: string, own: boolean, kind: string | null, night: boolean, amount: number, in_stay: boolean, terms: RefundTier[] | null, label: string, on_date: string, units: number | null, standing: boolean, swapped: boolean, swap_refund: number | null, open: boolean }>
}

/**
 * Every host's (or one's) own stops owed up to a day and not on a payout that
 * was sent or paid, and the stops whose day has passed but whose money isn't
 * settled. `upTo` as the list takes it (yesterday).
 */
export async function ownStops(tx: Tx | Db, orgId: string | null, upTo: string): Promise<{ owed: OwnStop[], waiting: Array<WaitingStop & { organizationId: string }> }> {
  const paid = await paidHosts(tx, orgId)
  if (!paid.length) return { owed: [], waiting: [] }
  const rows = (await tx.execute(sql`
    select b.id, b.organization_id, b.code, b.status, b.on_date::text as on_date, b.nights, b.total_pesewas, b.in_stay_pesewas, b.discount_pesewas,
      coalesce(b.code_terms->>'kind' = 'founding', false) as founding, b.tax_terms, b.policy, b.launch_terms,
      to_char(b.cancelled_at at time zone 'UTC', 'YYYY-MM-DD') as cancelled_on, b.on_credit_at is not null as on_credit,
      -- What is in and staying: a payment held for a refund (D268) counts as nothing, a refund from the moment it is asked for
      ((select coalesce(sum(p.amount_pesewas), 0) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null)
        - (select coalesce(sum(r.amount_pesewas), 0) from payment_refund r join payment rp on rp.id = r.payment_id where r.booking_id = b.id and r.status in ('pending', 'processed') and rp.refund_held_at is null)
        + (select coalesce(sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end), 0) from bank_transfer t where t.booking_id = b.id and t.status = 'received'))::int as held,
      ls.lines
    from booking b
    cross join lateral (
      select jsonb_agg(jsonb_build_object('id', l.id, 'own', l.supplier_organization_id = b.organization_id, 'kind', p.kind, 'night', coalesce(l.price_basis = 'night', false),
        'amount', l.amount_pesewas, 'in_stay', l.stay_order_id is not null, 'terms', l.refund_tiers, 'label', l.label, 'on_date', l.on_date::text, 'units', l.units,
        'standing', l.status in ('held', 'accepted', 'quoted'), 'swapped', l.swapped_at is not null,
        'swap_refund', (select w.refund_pesewas from weather_change w where w.line_id = l.id and w.kind = 'swap' and w.status = 'applied' limit 1),
        'open', not exists (select 1 from payout_item i join payout po on po.id = i.payout_id where i.booking_line_id = l.id and po.status not in ('owed', 'failed'))) order by l.sort_order, l.id) as lines
      from booking_line l left join product p on p.id = l.product_id
      -- Standing stops, and cancelled ones that had been committed to, as a partner's are counted (D84): never one said no to
      where l.booking_id = b.id and l.amount_pesewas is not null and l.decline_reason is null
        and (l.status in ('held', 'accepted', 'quoted') or (l.status = 'cancelled' and (not l.asked or l.answered_at is not null)))
    ) ls
    where b.organization_id = any(${sql.param(paid)}::uuid[])
      and (b.status in ('confirmed', 'balance_due', 'paid', 'completed') or (b.status = 'cancelled' and b.cancel_reason = 'guest'))
      and exists (select 1 from booking_line l where l.booking_id = b.id and l.supplier_organization_id = b.organization_id
        and not exists (select 1 from payout_item i join payout po on po.id = i.payout_id where i.booking_line_id = l.id and po.status not in ('owed', 'failed')))
    order by b.on_date, b.code`)).rows as unknown as Row[]
  const owed: OwnStop[] = []
  const waiting: Array<WaitingStop & { organizationId: string }> = []
  for (const b of rows) {
    const cancelled = b.status === 'cancelled'
    const lines = (b.lines ?? []).filter(l => cancelled || l.standing || l.swapped)
    const input: HostPayBooking = {
      kind: cancelled ? 'late_cancel' : 'delivered',
      discountPesewas: Number(b.discount_pesewas),
      tripTotalPesewas: Number(b.total_pesewas ?? 0) - Number(b.in_stay_pesewas),
      founding: b.founding,
      taxTerms: b.tax_terms,
      policy: b.policy?.refundTiers?.length ? b.policy.refundTiers : b.launch_terms?.length ? b.launch_terms : LAUNCH_TERMS,
      daysBefore: cancelled && b.cancelled_on ? wholeDaysBefore(b.on_date, b.cancelled_on) : 0,
      heldPesewas: Number(b.held),
      lines: lines.map((l): HostPayLine => ({ id: l.id, own: l.own, kind: l.kind, night: l.night, amountPesewas: Number(l.amount), inStay: l.in_stay, terms: l.terms, swapKeptPesewas: l.swapped ? Math.max(0, Number(l.amount) - Number(l.swap_refund ?? l.amount)) : null }))
    }
    const settled = b.total_pesewas != null && ['paid', 'completed'].includes(b.status) && Number(b.held) >= Number(b.total_pesewas)
    // More in than the terms kept: a refund wasn't sent, or failed. On credit a company may have paid ahead, and is paid back by bank (D287)
    const refundOpen = cancelled && !b.on_credit && Number(b.held) > termsKept(input)
    const byId = new Map(lines.map(l => [l.id, l]))
    for (const s of hostStops(input)) {
      const l = byId.get(s.lineId)!
      if (!l.open) continue
      // A stay is over when its guests leave; a swapped or cancelled stop is settled the day it happened
      const overOn = !cancelled && !l.swapped ? plusDays(l.on_date, l.night ? Math.max(1, Number(b.nights ?? 1)) : 0) : null
      if (overOn && overOn > upTo) continue
      const at = { organizationId: b.organization_id, bookingCode: b.code, label: l.label, onDate: l.on_date }
      if (cancelled ? refundOpen : !settled) waiting.push({ ...at, why: cancelled ? 'refund_open' : 'not_paid_up' })
      else if (s.amountPesewas > 0) owed.push({ ...s, ...at, kind: cancelled || l.swapped ? 'late_cancel' : 'delivered', units: Number(l.units ?? 0) })
    }
  }
  return { owed, waiting }
}

const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * Why a host's payout can't be paid yet, or null: asked inside the lock that
 * pays it. Every stop on it is worked out again, so a refund, a reversed bank
 * transfer or a changed booking since the list was built stops the money.
 */
export async function hostBlockedOn(tx: Tx, p: { id: string, organizationId: string }, upTo: string): Promise<string | null> {
  if (!usePayoutService().enabled) return 'Payouts are switched off (NUXT_PAYOUTS_ENABLED), so hosts aren\'t paid from the list.'
  if (!(await paysOwnStops(tx, p.organizationId))) return 'This host is paid another way: Paying hosts, in System → Hosts\' payouts, says so.'
  const now = new Map((await ownStops(tx, p.organizationId, upTo)).owed.map(s => [s.lineId, s.amountPesewas]))
  const items = (await tx.execute(sql`select booking_line_id as line_id, booking_code, amount_pesewas from payout_item where payout_id = ${p.id}::uuid`)).rows as { line_id: string, booking_code: string, amount_pesewas: number }[]
  const off = items.filter(i => now.get(i.line_id) !== Number(i.amount_pesewas))
  if (off.length) return `${off.length === 1 ? `A stop on ${off[0]!.booking_code} changed` : `${off.length} stops changed`} since the list was built: money went back to a guest, or the booking changed. Build the list again.`
  return null
}
