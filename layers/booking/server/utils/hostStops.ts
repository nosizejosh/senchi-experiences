import { sql } from 'drizzle-orm'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { hostRulesOverTime } from '../../../../server/utils/ruleSettings'
import { daysBefore as wholeDaysBefore, LAUNCH_TERMS, type RefundTier } from '../../../catalogue/shared/utils/cancellation'
import { rulesSince } from '../../../shared/shared/utils/ruleSettings'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import { HOST_CHARGE_RULES, HOST_PAY_RULES, type HostChargeRules } from '../../shared/utils/hostPayRules'
import { accraDate, daysBetween } from '../../shared/utils/payouts'
import { commissionAt, hostStops, termsKept, type HostPayBooking, type HostPayLine, type HostStopPay } from '../../shared/utils/hostPay'

/**
 * A host's own stops for the payout list (#730, D328): what is owed now, and
 * what still waits. Read from the bookings every time, never from a request,
 * so the list, and the check just before money goes, are the same sums.
 *
 * Fixed blocks (D328), no setting reaches them:
 * - nothing while payouts are switched off (`NUXT_PAYOUTS_ENABLED`);
 * - never 82Brands itself;
 * - a stop counts only from the day the host was switched on: whatever was over
 *   before was paid another way, and would be paid twice;
 * - a stop counts only when the guest has paid the whole booking, less in
 *   proportion what went back, and never while a refund is on its way (one that
 *   fails would leave the host short); a stay only once its guests have left; something ordered in the flat only once the host tapped Done;
 * - a late cancellation counts only what was kept and is in, and only once every
 *   refund of it has been sent.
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
  /** 82Brands' commission, as set when it was booked (#731) */
  chargePercent: number
}
export interface WaitingStop { bookingCode: string, label: string, onDate: string, why: 'not_paid_up' | 'refund_open' | 'on_credit' | 'not_done' }

/** The hosts switched on for the list, all or one, each with the day it was: never 82Brands itself. Says nothing of payouts being on */
export async function hostsSwitchedOn(db: Tx | Db, orgId: string | null): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const hosts = (await db.execute(sql`select id from organization where is_host and not is_platform and (${orgId}::uuid is null or id = ${orgId}::uuid)`)).rows as { id: string }[]
  for (const h of hosts) {
    const { at, changes } = await hostRulesOverTime(HOST_PAY_RULES, h.id, db)
    const since = rulesSince(at, changes, x => x.payOwn === 'on')
    if (since) out.set(h.id, accraDate(since))
  }
  return out
}

/** The hosts 82Brands pays from the list now: the ones switched on, while payouts are */
export const paidHosts = async (db: Tx | Db, orgId: string | null): Promise<Map<string, string>> => usePayoutService().enabled ? await hostsSwitchedOn(db, orgId) : new Map()

/** Why Paying hosts can't be saved like this, or null: on only while payouts are on, so the day it counts from is a day the list could pay */
export const hostPayProblem = (g: { key: string }, settings: Record<string, unknown>) =>
  g.key === HOST_PAY_RULES.key && settings.payOwn === 'on' && !usePayoutService().enabled ? 'Payouts are switched off (NUXT_PAYOUTS_ENABLED). Switch them on first, then this.' : null


export const paysOwnStops = async (db: Tx | Db, orgId: string) => (await paidHosts(db, orgId)).has(orgId)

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
  /** On credit: what cancelling still charges the company; null when Finance settles it by hand (D287) */
  cancel_charge_pesewas: number | null
  /** Settled by hand: Finance put the shares of the charge on the list (#921, D394) */
  shares_listed: boolean
  refund_pending: boolean
  created_at: Date | string
  held: number
  lines: Array<{ done: boolean, swapped_on: string | null, id: string, own: boolean, kind: string | null, night: boolean, amount: number, in_stay: boolean, terms: RefundTier[] | null, label: string, on_date: string, units: number | null, standing: boolean, swapped: boolean, swap_refund: number | null, open: boolean }>
}

/**
 * Every host's (or one's) own stops owed up to a day and not on a payout that
 * was sent or paid, and the stops whose day has passed but whose money isn't
 * settled. `upTo` as the list takes it (yesterday).
 */
export async function ownStops(tx: Tx | Db, orgId: string | null, upTo: string, asIfListed: string | null = null): Promise<{ owed: OwnStop[], waiting: Array<WaitingStop & { organizationId: string }> }> {
  const paid = await paidHosts(tx, orgId)
  if (!paid.size) return { owed: [], waiting: [] }
  const rows = (await tx.execute(sql`
    select b.id, b.organization_id, b.code, b.status, b.on_date::text as on_date, b.nights, b.total_pesewas, b.in_stay_pesewas, b.discount_pesewas,
      coalesce(b.code_terms->>'kind' = 'founding', false) as founding, b.tax_terms, b.policy, b.launch_terms,
      to_char(b.cancelled_at at time zone 'UTC', 'YYYY-MM-DD') as cancelled_on, b.on_credit_at is not null as on_credit, b.cancel_charge_pesewas, b.charge_shares_at is not null as shares_listed, b.created_at,
      exists (select 1 from payment_refund r where r.booking_id = b.id and r.status = 'pending') as refund_pending,
      -- What is in and staying: a payment held for a refund (D268) counts as nothing, a refund from the moment it is asked for
      ((select coalesce(sum(p.amount_pesewas), 0) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null)
        - (select coalesce(sum(r.amount_pesewas), 0) from payment_refund r join payment rp on rp.id = r.payment_id where r.booking_id = b.id and r.status in ('pending', 'processed') and rp.refund_held_at is null)
        + (select coalesce(sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end), 0) from bank_transfer t where t.booking_id = b.id and t.status = 'received'))::int as held,
      ls.lines
    from booking b
    cross join lateral (
      select jsonb_agg(jsonb_build_object('id', l.id, 'own', l.supplier_organization_id = b.organization_id, 'kind', p.kind, 'night', coalesce(l.price_basis = 'night', false),
        'amount', l.amount_pesewas, 'in_stay', l.stay_order_id is not null, 'terms', l.refund_tiers, 'label', l.label, 'on_date', l.on_date::text, 'units', l.units,
        'standing', l.status in ('held', 'accepted', 'quoted'), 'swapped', l.swapped_at is not null, 'swapped_on', to_char(l.swapped_at at time zone 'UTC', 'YYYY-MM-DD'),
        'done', l.stay_order_id is null or exists (select 1 from stay_order_item si where si.booking_line_id = l.id and si.status = 'done'),
        'swap_refund', (select w.refund_pesewas from weather_change w where w.line_id = l.id and w.kind = 'swap' and w.status = 'applied' limit 1),
        'open', not exists (select 1 from payout_item i join payout po on po.id = i.payout_id where i.booking_line_id = l.id and po.status not in ('owed', 'failed'))) order by l.sort_order, l.id) as lines
      from booking_line l left join product p on p.id = l.product_id
      -- Standing stops, and cancelled ones that had been committed to, as a partner's are counted (D84): never one said no to
      where l.booking_id = b.id and l.amount_pesewas is not null and l.decline_reason is null
        and (l.status in ('held', 'accepted', 'quoted') or (l.status = 'cancelled' and (not l.asked or l.answered_at is not null)))
    ) ls
    where b.organization_id = any(${sql.param([...paid.keys()])}::uuid[]) and (${asIfListed}::uuid is null or b.id = ${asIfListed}::uuid)
      and (b.status in ('confirmed', 'balance_due', 'paid', 'completed') or ((b.status = 'cancelled' or (b.status = 'refunded' and b.id = ${asIfListed}::uuid)) and b.cancel_reason = 'guest'))
      and exists (select 1 from booking_line l where l.booking_id = b.id and l.supplier_organization_id = b.organization_id
        and not exists (select 1 from payout_item i join payout po on po.id = i.payout_id where i.booking_line_id = l.id and po.status not in ('owed', 'failed')))
    order by b.on_date, b.code`)).rows as unknown as Row[]
  const owed: OwnStop[] = []
  const waiting: Array<WaitingStop & { organizationId: string }> = []
  // A booking keeps the commission it was made under (D267), read from the setting's history (#731)
  const charges = new Map<string, (at: Date) => HostChargeRules>()
  for (const id of new Set(rows.map(r => r.organization_id))) charges.set(id, (await hostRulesOverTime(HOST_CHARGE_RULES, id, tx)).at)
  for (const b of rows) {
    const chargePercent = commissionAt(charges.get(b.organization_id)!, new Date(b.created_at))
    const cancelled = b.status === 'cancelled' || b.status === 'refunded'
    // Settled with the company by hand (D287): the host's share is paid by hand too, unless Finance put it on the list (#921, D394)
    const byHand = cancelled && b.on_credit && b.cancel_charge_pesewas == null
    if (byHand && !b.shares_listed && b.id !== asIfListed) continue
    const lines = (b.lines ?? []).filter(l => cancelled || l.standing || l.swapped)
    const input: HostPayBooking = {
      kind: cancelled ? 'late_cancel' : 'delivered',
      discountPesewas: Number(b.discount_pesewas),
      totalPesewas: Number(b.total_pesewas ?? 0),
      tripTotalPesewas: Number(b.total_pesewas ?? 0) - Number(b.in_stay_pesewas),
      founding: b.founding,
      taxTerms: b.tax_terms,
      policy: b.policy?.refundTiers?.length ? b.policy.refundTiers : b.launch_terms?.length ? b.launch_terms : LAUNCH_TERMS,
      daysBefore: cancelled && b.cancelled_on ? wholeDaysBefore(b.on_date, b.cancelled_on) : 0,
      heldPesewas: b.id === asIfListed ? Number.MAX_SAFE_INTEGER : Number(b.held),
      commissionPercent: chargePercent,
      lines: lines.map((l): HostPayLine => ({ id: l.id, own: l.own, kind: l.kind, night: l.night, amountPesewas: Number(l.amount), inStay: l.in_stay, terms: l.terms, swapKeptPesewas: l.swapped ? Math.max(0, Number(l.amount) - Number(l.swap_refund ?? l.amount)) : null }))
    }
    // Paid in full once: what went back since is taken off in `hostStops()`
    const settled = b.total_pesewas != null && ['paid', 'completed'].includes(b.status)
    const since = paid.get(b.organization_id)!
    // More in than the terms kept: a refund wasn't sent, or failed. On credit a company may have paid ahead, and is paid back by bank (D287)
    const kept = cancelled ? termsKept(input) : 0
    const refundOpen = cancelled && !b.on_credit && Number(b.held) > kept
    // On credit the company still owes what the terms kept (D287): paid whole once it is in, never a part of it
    // By hand, Finance agreed the charge: what is in is all of it, and the host's share is cut to match
    const creditOpen = cancelled && b.on_credit && !byHand && Number(b.held) < kept
    const byId = new Map(lines.map(l => [l.id, l]))
    // What each stop would be owed with all its money in, so one that waits is seen even while nothing is
    const sums = new Map(hostStops(input).map(x => [x.lineId, x]))
    for (const whole of hostStops({ ...input, heldPesewas: Number.MAX_SAFE_INTEGER })) {
      const l = byId.get(whole.lineId)!
      if (!l.open) continue
      // A stay is over when its guests leave (a night added later, that night)
      const ends = plusDays(l.on_date, l.night ? Math.max(1, Number(b.nights ?? 1) - daysBetween(b.on_date, l.on_date)) : 0)
      // A swapped or cancelled stop is settled that day, but never later than its own: cancelling an old trip can't bring back one paid by hand
      const settledOn = cancelled ? b.cancelled_on! : l.swapped ? l.swapped_on! : null
      const overOn = settledOn && settledOn < ends ? settledOn : ends
      if (overOn < since || (!settledOn && overOn > upTo)) continue
      const at = { organizationId: b.organization_id, bookingCode: b.code, label: l.label, onDate: l.on_date }
      const why = cancelled ? (refundOpen ? 'refund_open' : creditOpen ? 'on_credit' : null) : !settled ? 'not_paid_up' : b.refund_pending ? 'refund_open' : !l.done && !l.swapped ? 'not_done' : null
      if (why) waiting.push({ ...at, why })
      else {
        const x = sums.get(whole.lineId)
        if (x && x.amountPesewas > 0) owed.push({ ...x, ...at, kind: cancelled || l.swapped ? 'late_cancel' : 'delivered', units: Number(l.units ?? 0), chargePercent })
      }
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
