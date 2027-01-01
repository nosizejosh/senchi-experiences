import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { withholdingOn, type TaxSettings } from '../../../catalogue/shared/utils/tax'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { affiliate, affiliateEarning, hostCharge, hostChargeTake, hostPayoutAccount, organization, partnerProfile, payout, payoutItem, scoutPayLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { safeSubject } from '~~/server/utils/outbox'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import { raiseAttention } from './attention'
import { payeeYear } from './payeeYear'
import { blockedOn, creditPayout } from './splitCheckout'
import { getCodeSettings } from './codeSettings'
import { chargesOn, chargeSubscriptions, takeSubscription } from './hostCharges'
import { hostBlockedOn, ownStops } from './hostStops'
import { putScoutPayOn, scoutPayEras, scoutPayEver, waitingScoutPay, workOutScoutPay } from '../../../field/server/utils/scoutPay'
import { scoutPayLines } from '../../../field/server/utils/scoutPayRead'
import { joinPayout } from '../../../field/shared/utils/scoutPay'
import { accraDate, listWeek, owedFor } from '../../shared/utils/payouts'
import type { PartnerTier } from '../../../catalogue/shared/utils/cancellation'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ruleValueWords } from '../../../shared/shared/utils/ruleSettings'
import { PAYSTACK_RULES } from '../../shared/utils/termsFeesRules'
import { brandLead, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { addTipRewards, tipLines, tipStatementRows } from '../../../field/server/utils/tipPayouts'

/**
 * The payout list (#46, D124). Each Monday the job adds to each partner's
 * open payout everything owed that isn't on a payout yet, stops delivered up
 * to last Sunday (a build later in the week takes them up to yesterday):
 * stops delivered (the trip day has passed on a standing booking) and what
 * the partner keeps of a guest's late cancellation (D9, D84). Paid by hand
 * with the mobile-money reference, or by Paystack transfer behind
 * NUXT_PAYOUTS_ENABLED (D12) with the OTP Paystack sends Josh (D25).
 * What Paystack split to a partner at checkout (#67, D290) is counted as already
 * paid: the list asks only for the rest.
 * Affiliates are on it too (#533, D228): their earnings on this host's
 * bookings of completed months, once they reach the smallest monthly payout.
 * And hosts, for their own stays and experiences (#730, D328): a payout whose
 * payee is the host itself (`hostStops.ts` works out what each stop is owed).
 * And scouts, on the platform organisation's own list (#1107, D503): each is a
 * payee as an affiliate is, and `layers/field/` works out what they earned.
 * Amounts come only from here, never from a request.
 */

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
type Db = ReturnType<typeof getAdminDB> | Tx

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
  /** The line's total when a stay's nights have different rates (#209) */
  netPesewas: number | null
  rateFromToday: boolean
  cancelledOn: string | null
  partnerTerms: PartnerTier[] | null
}

/** The company has money in by bank on booking `b`, less what was paid back: with none, there is no charge to share (#921) */
const bankedSql = sql`(select coalesce(sum(case bt.direction when 'out' then -bt.amount_pesewas else bt.amount_pesewas end), 0) from bank_transfer bt where bt.booking_id = b.id and bt.status = 'received') > 0`

/**
 * Stops owed to a partner, not on any payout yet. A delivered stop: a
 * standing line of a confirmed, balance-due, paid or completed booking whose
 * day is `upTo` or before. A late cancellation, as soon as it happens: a
 * guest-cancelled booking that had money in, on a stop its partner had committed to (an
 * instant stop, or one they said yes to, D84). Lines booked before #46 carry
 * no rate: today's product rate is used and flagged.
 */
async function candidates(orgId: string | null, upTo: string, asIfListed: string | null = null): Promise<Candidate[]> {
  const r = await getAdminDB().execute(sql`
    select l.id as line_id, l.organization_id, l.supplier_organization_id as partner_id, b.code, l.label, l.on_date::text as on_date,
      coalesce(l.units, 0) as units, l.unit_net_pesewas, l.net_pesewas, l.partner_terms,
      case when b.status in ('cancelled', 'refunded') or l.swapped_at is not null then 'late_cancel' else 'delivered' end as kind,
      to_char(coalesce(l.swapped_at, b.cancelled_at) at time zone 'UTC', 'YYYY-MM-DD') as cancelled_on,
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
      and (${asIfListed}::uuid is null or l.booking_id = ${asIfListed}::uuid)
      and (
        (b.status in ('confirmed', 'balance_due', 'paid', 'completed') and l.status in ('held', 'accepted', 'quoted') and l.on_date <= ${upTo}::date)
        or ((b.status = 'cancelled' or (b.status = 'refunded' and b.id = ${asIfListed}::uuid)) and b.cancel_reason = 'guest'
          and l.status = 'cancelled' and l.decline_reason is null and (not l.asked or l.answered_at is not null) and l.amount_pesewas is not null
          -- On credit the charge is owed, not paid yet (#632, D287): 82Brands carries it, so the partner is owed its share as for any booking on credit (D254)
          and (coalesce(b.cancel_charge_pesewas, 0) > 0 or exists (select 1 from payment pm where pm.booking_id = b.id and pm.status = 'success')
            -- Settled by hand, and Finance said so when it recorded the company's money (#921, D394); or asked about, before anyone has
            or (b.charge_shares_at is not null and ${bankedSql}) or b.id = ${asIfListed}::uuid))
        -- Swapped out for an indoor stop because of the weather (#590, D261): its partner keeps what its terms keep, as a late cancellation
        or (b.status in ('confirmed', 'balance_due', 'paid', 'completed') and l.status = 'cancelled' and l.swapped_at is not null
          and l.decline_reason is null and (not l.asked or l.answered_at is not null) and l.amount_pesewas is not null)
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
      netPesewas: x.net_pesewas == null ? null : Number(x.net_pesewas),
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

/** What each partner would be owed for a cancelled booking settled by hand, were its shares on the list (#921): stops not on a payout, by partner; null when one has no rate */
export async function partnerSharesIf(bookingId: string): Promise<{ name: string, amountPesewas: number | null }[]> {
  const found = await candidates(null, listWeek(accraDate()).upTo, bookingId)
  if (!found.length) return []
  const names = new Map((await getAdminDB().select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, [...new Set(found.map(c => c.partnerId))]))).map(o => [o.id, o.name]))
  const by = new Map<string, number | null>()
  for (const c of found) {
    const owed = owedFor(c.kind, c)
    if (owed?.amountPesewas === 0) continue
    const sofar = by.has(c.partnerId) ? by.get(c.partnerId)! : 0
    by.set(c.partnerId, owed && sofar != null ? sofar + owed.amountPesewas : null)
  }
  return [...by].map(([id, amountPesewas]) => ({ name: names.get(id) ?? 'A partner', amountPesewas }))
}

/** The list's lock: a build, and anything that takes stops off it, one at a time. Before any booking's, as a build takes none */
export const lockList = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)

export interface ListedShare { itemId: string, payoutId: string, code: string, /** Still to pay, so it can come off */ open: boolean, /** The host's own stop, sent or paid before more of the charge came in */ hostBefore: boolean }
/**
 * The stops a charge settled by hand has on payouts (#921, D394): never a
 * partner's that joined because the guest also paid by card or mobile money,
 * nor one swapped out for the weather.
 */
export async function listedShares(db: Pick<Tx, 'execute'>, bookingId: string): Promise<ListedShare[]> {
  const rows = (await db.execute(sql`
    select i.id, i.payout_id, p.code, p.status, l.supplier_organization_id = l.organization_id
        and exists (select 1 from bank_transfer t where t.booking_id = l.booking_id and t.direction = 'in' and t.status = 'received' and t.recorded_at > p.paid_at) as host_before
    from payout_item i join payout p on p.id = i.payout_id join booking_line l on l.id = i.booking_line_id
    where l.booking_id = ${bookingId}::uuid and i.kind = 'late_cancel' and l.swapped_at is null
      and (l.supplier_organization_id = l.organization_id or not exists (select 1 from payment pm where pm.booking_id = l.booking_id and pm.status = 'success'))
    order by p.code`)).rows as Array<{ id: string, payout_id: string, code: string, status: string, host_before: boolean | null }>
  return rows.map(r => ({ itemId: r.id, payoutId: r.payout_id, code: r.code, open: ['owed', 'failed'].includes(r.status), hostBefore: !!r.host_before }))
}

/**
 * Takes those stops off every payout still to pay, and works out again what is
 * left of each: its tax, what the partner had at checkout and a host's
 * subscription. One sent or paid stays as it is. Under the list's lock
 * (`lockList()`). Says which payouts it left.
 */
export async function takeSharesOff(tx: Tx, bookingId: string): Promise<{ off: string[], left: string[] }> {
  await tx.execute(sql`select id from payout where id in (select i.payout_id from payout_item i join booking_line l on l.id = i.booking_line_id where l.booking_id = ${bookingId}::uuid) order by id for update`)
  const shares = await listedShares(tx, bookingId)
  const open = shares.filter(s => s.open)
  if (open.length) {
    await tx.delete(payoutItem).where(inArray(payoutItem.id, open.map(s => s.itemId)))
    const wht = (await getTaxSettings()).settings.withholding
    for (const id of new Set(open.map(s => s.payoutId))) {
      await tx.delete(hostChargeTake).where(eq(hostChargeTake.payoutId, id))
      await retotal(tx, id)
      await withholdOn(tx, id, wht)
      await creditPayout(tx, id)
      await takeSubscription(tx, id)
    }
  }
  const codes = (list: ListedShare[]) => [...new Set(list.map(s => s.code))]
  return { off: codes(open), left: codes(shares.filter(s => !s.open)) }
}

/** What a payout comes to once stops came off it: a failed one's tax follows its new amount, an owed one's is worked out again by the caller */
const retotal = (tx: Tx, payoutId: string) => tx.execute(sql`update payout set split_pesewas = 0, charge_pesewas = 0, amount_pesewas = t.n, withheld_pesewas = floor(t.n::numeric * wht_rate_bp / 10000)::int
      from (select coalesce(sum(amount_pesewas), 0)::int as n from payout_item where payout_id = ${payoutId}::uuid) t where payout.id = ${payoutId}::uuid`)

/**
 * Builds the list (the Monday job, or "Build the list now"): each owed stop
 * joins its partner's open payout, or a new one for this week. One build at
 * a time; a stop is paid once (unique line). Returns what changed.
 */
export async function buildPayouts(opts: { orgId?: string | null, today?: string, by?: string | null } = {}) {
  const { weekOf, upTo } = listWeek(opts.today ?? accraDate())
  const db = getAdminDB()
  // Scouts' pay (#1107): its settings are read before the lock
  const scoutEras = await scoutPayEras()
  return await db.transaction(async (tx) => {
    await lockList(tx)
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
      const open = await openPayout(tx, g.org, g.partner, weekOf)
      await tx.insert(payoutItem).values(g.items.map(i => ({
        organizationId: g.org,
        payoutId: open.id,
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
      await tx.update(payout).set({ amountPesewas: sql`(select coalesce(sum(amount_pesewas), 0) from payout_item where payout_id = ${open.id})` }).where(eq(payout.id, open.id))
      touched.push(open.code)
    }
    // Hosts, for their own stays and experiences (#730, D328)
    const own = await addHostStops(tx, { orgId: opts.orgId ?? null, upTo, weekOf })
    touched.push(...own.payouts)
    // A month's subscription, once it is over (#731, D329); taken off below, after tax
    const subscriptions = await chargeSubscriptions(tx, opts.orgId ?? null, opts.today ?? accraDate())
    // Affiliates (#533, D228): earnings of completed months, monthly, once they reach the smallest payout
    const aff = await addAffiliateEarnings(tx, { orgId: opts.orgId ?? null, today: opts.today ?? accraDate(), weekOf })
    touched.push(...aff.payouts)
    // Spotters paid in cash (#1110, D508), on 82Brands' own list; off until that setting is on
    const tips = await addTipRewards(tx, { orgId: opts.orgId ?? null, weekOf })
    touched.push(...tips)
    // Scouts (#1107, D503): what they earned that is on no payout yet
    const scouts = await addScoutPay(tx, { orgId: opts.orgId ?? null, today: opts.today ?? accraDate(), weekOf, eras: scoutEras })
    touched.push(...scouts.payouts)
    // Every owed payout, not only those with new stops (D216): a change of settings or a partner's kind applies at the next build
    // A failed one is owed again: its tax stays as it was sent, but shares settled or returned since are counted (#67)
    const owedNow = await tx.select({ id: payout.id }).from(payout)
      .where(and(inArray(payout.status, ['owed', 'failed']), opts.orgId ? eq(payout.organizationId, opts.orgId) : sql`true`)).orderBy(payout.weekOf, payout.code)
    const atCheckout: string[] = []
    for (const o of owedNow) {
      await withholdOn(tx, o.id, wht)
      // What the partner already has from checkout (#67, D290); a payout it covers whole is paid
      const covered = await creditPayout(tx, o.id)
      if (covered) atCheckout.push(covered)
      await takeSubscription(tx, o.id)
    }
    // Earnings follow their payout (paid, or owed again), in case a status change ever missed them
    await syncAffiliateEarnings(tx, null)
    const added = [...groups.values()].reduce((n, g) => n + g.items.length, 0) + own.added
    if (added || own.removed || subscriptions || aff.earnings || scouts.lines || tips.length || atCheckout.length) {
      await trace({ action: 'payout.list_built', userId: opts.by ?? undefined, subject: { type: 'payout', id: weekOf }, facts: { weekOf, upTo, payouts: touched, stops: added, noRate, hostStops: own.added, hostStopsTakenOff: own.removed, subscriptions, affiliateEarnings: aff.earnings, affiliatesCarried: aff.carried, items: scouts.lines, paidAtCheckout: atCheckout } })
    }
    return { weekOf, upTo, payouts: touched, stops: added, noRate, hostStops: own.added, hostStopsTakenOff: own.removed, subscriptions, affiliateEarnings: aff.earnings, affiliatesCarried: aff.carried, scoutLines: scouts.lines, paidAtCheckout: atCheckout.length }
  })
}

/** The payee's open payout at a host, locked, or a new one for this week. Under the list's lock */
async function openPayout(tx: Tx, orgId: string, payeeId: string, weekOf: string): Promise<{ id: string, code: string }> {
  const [open] = await tx.select({ id: payout.id, code: payout.code }).from(payout)
    .where(and(eq(payout.organizationId, orgId), eq(payout.partnerOrganizationId, payeeId), eq(payout.status, 'owed'))).for('update').limit(1)
  if (open) return open
  const [{ n }] = (await tx.execute(sql`select count(*)::int as n from payout where week_of = ${weekOf}::date`)).rows as { n: number }[]
  const code = `PO-${weekOf.replaceAll('-', '')}-${String(n + 1).padStart(2, '0')}`
  const [made] = await tx.insert(payout).values({ organizationId: orgId, partnerOrganizationId: payeeId, code, weekOf }).returning({ id: payout.id, code: payout.code })
  return made!
}

/** A payout to the host itself, for its own stops (#730) */
const isHostsOwn = sql`${payout.partnerOrganizationId} = ${payout.organizationId}`
/** A payout to a scout (#1107): by what is on it, so it stays one once the person is deleted */
const isScouts = sql<boolean>`exists (select 1 from scout_pay_line sp where sp.affiliate_id = ${payout.affiliateId})`

/**
 * Hosts' own stops (#730, D328), under the list's lock. Unlike a partner's,
 * what is on a payout still to pay is worked out again on every build: a stop
 * whose money went back to the guest since, or that is owed a different
 * amount, comes off, and joins again as it now stands. Once sent or paid, a
 * payout's stops never change. Nothing while payouts are switched off.
 */
async function addHostStops(tx: Tx, o: { orgId: string | null, upTo: string, weekOf: string }) {
  if (!usePayoutService().enabled) return { payouts: [] as string[], added: 0, removed: 0 }
  // The payouts first, locked: one paid meanwhile is then seen as paid, and its stops never join twice
  const open = await tx.select({ id: payout.id, code: payout.code, status: payout.status }).from(payout)
    .where(and(isHostsOwn, inArray(payout.status, ['owed', 'failed']), o.orgId ? eq(payout.organizationId, o.orgId) : sql`true`)).orderBy(payout.id).for('update')
  const { owed } = await ownStops(tx, o.orgId, o.upTo)
  const now = new Map(owed.map(s => [s.lineId, s]))
  let removed = 0
  for (const p of open) {
    const items = await tx.select({ id: payoutItem.id, lineId: payoutItem.bookingLineId, amount: payoutItem.amountPesewas }).from(payoutItem).where(eq(payoutItem.payoutId, p.id))
    const off = items.filter(i => now.get(i.lineId)?.amountPesewas !== i.amount)
    for (const i of items) if (!off.includes(i)) now.delete(i.lineId)
    if (!off.length) continue
    removed += off.length
    await tx.delete(payoutItem).where(inArray(payoutItem.id, off.map(i => i.id)))
    // The months it took are owed again: worked out below, or by the next payout when this one failed (#731)
    await tx.delete(hostChargeTake).where(eq(hostChargeTake.payoutId, p.id))
    // What was withheld from a failed one follows its new amount; an owed one is worked out again below
    await retotal(tx, p.id)
  }
  const byHost = new Map<string, typeof owed>()
  for (const s of now.values()) byHost.set(s.organizationId, [...(byHost.get(s.organizationId) ?? []), s])
  const payouts: string[] = []
  for (const [host, stops] of byHost) {
    const to = await openPayout(tx, host, host, o.weekOf)
    await tx.insert(payoutItem).values(stops.map(s => ({
      organizationId: host,
      payoutId: to.id,
      bookingLineId: s.lineId,
      kind: s.kind,
      bookingCode: s.bookingCode,
      label: s.label,
      onDate: s.onDate,
      units: s.units,
      unitNetPesewas: s.units > 0 ? Math.round(s.amountPesewas / s.units) : s.amountPesewas,
      keepsPercent: s.keepsPercent,
      amountPesewas: s.amountPesewas,
      grossPesewas: s.grossPesewas,
      taxesPesewas: s.taxesPesewas,
      chargePercent: s.chargePercent,
      chargePesewas: s.chargePesewas
    }))).onConflictDoNothing({ target: payoutItem.bookingLineId })
    await tx.update(payout).set({ amountPesewas: sql`(select coalesce(sum(amount_pesewas), 0) from payout_item where payout_id = ${to.id})` }).where(eq(payout.id, to.id))
    payouts.push(to.code)
  }
  return { payouts, added: now.size, removed }
}

/**
 * Adds affiliates' earnings to the list (#533, D171, D228): owed, not on a
 * payout, on this host's bookings, with the trip in a month that has ended.
 * Each joins its affiliate's open payout at that host, or a new one once the
 * affiliate's total there reaches the smallest monthly payout (the setting);
 * less carries to the next build. Runs under the list's lock.
 */
async function addAffiliateEarnings(tx: Tx, o: { orgId: string | null, today: string, weekOf: string }) {
  const monthStart = `${o.today.slice(0, 7)}-01`
  const min = (await getCodeSettings()).settings.affiliate.minPayoutPesewas
  const rows = (await tx.execute(sql`
    select e.id, e.affiliate_id, b.organization_id, e.amount_pesewas
    from affiliate_earning e join booking b on b.id = e.booking_id
    where e.status = 'owed' and e.payout_id is null and e.on_date < ${monthStart}::date
      and (${o.orgId}::uuid is null or b.organization_id = ${o.orgId}::uuid)
    order by e.on_date
    for update of e`)).rows as Array<{ id: string, affiliate_id: string, organization_id: string, amount_pesewas: number }>
  const groups = new Map<string, { org: string, aff: string, ids: string[], total: number }>()
  for (const r of rows) {
    const key = `${r.organization_id}:${r.affiliate_id}`
    if (!groups.has(key)) groups.set(key, { org: r.organization_id, aff: r.affiliate_id, ids: [], total: 0 })
    const g = groups.get(key)!
    g.ids.push(r.id)
    g.total += Number(r.amount_pesewas)
  }
  // The smallest payout is per affiliate (D171), across hosts: what they're owed everywhere, on an open payout or not
  const owedAll = new Map<string, number>()
  for (const g of groups.values()) owedAll.set(g.aff, (owedAll.get(g.aff) ?? 0) + g.total)
  const open = (await tx.execute(sql`select affiliate_id, sum(amount_pesewas)::int as n from payout where affiliate_id is not null and status = 'owed' group by 1`)).rows as Array<{ affiliate_id: string, n: number }>
  for (const o of open) owedAll.set(o.affiliate_id, (owedAll.get(o.affiliate_id) ?? 0) + Number(o.n))
  // A tour organiser who is paused may be leaving (#992, D429): what they're owed goes out however small, or it could never be settled
  const paused = new Set(((await tx.execute(sql`select a.id from affiliate a join organiser_profile o on o.organization_id = a.organiser_id where o.paused_at is not null`)).rows as { id: string }[]).map(r => r.id))
  const payouts: string[] = []
  let earnings = 0
  let carried = 0
  for (const g of groups.values()) {
    let [open] = await tx.select({ id: payout.id, code: payout.code }).from(payout)
      .where(and(eq(payout.organizationId, g.org), eq(payout.affiliateId, g.aff), eq(payout.status, 'owed'))).for('update').limit(1)
    if (!open) {
      // Less than the smallest monthly payout carries to next month (D171)
      if ((owedAll.get(g.aff) ?? 0) < (paused.has(g.aff) ? 0 : min) || g.total === 0) {
        carried++
        continue
      }
      const [{ n }] = (await tx.execute(sql`select count(*)::int as n from payout where week_of = ${o.weekOf}::date`)).rows as { n: number }[]
      const code = `PO-${o.weekOf.replaceAll('-', '')}-${String(n + 1).padStart(2, '0')}`
      ;[open] = await tx.insert(payout).values({ organizationId: g.org, partnerOrganizationId: null, affiliateId: g.aff, code, weekOf: o.weekOf }).returning({ id: payout.id, code: payout.code })
    }
    await tx.update(affiliateEarning).set({ payoutId: open!.id }).where(and(inArray(affiliateEarning.id, g.ids), sql`${affiliateEarning.payoutId} is null`, eq(affiliateEarning.status, 'owed')))
    await tx.update(payout).set({ amountPesewas: sql`(select coalesce(sum(amount_pesewas), 0) from affiliate_earning where payout_id = ${open!.id})` }).where(eq(payout.id, open!.id))
    earnings += g.ids.length
    payouts.push(open!.code)
  }
  return { payouts, earnings, carried }
}

/**
 * Adds scouts' pay to the platform organisation's list (#1107, D503), under
 * the list's lock: first works out what is new, then puts each scout's lines
 * on their open payout there, or a new one. What was taken back comes off it;
 * until they have earned that much, nothing is paid (`joinPayout()`). Nothing
 * until it has once been switched on.
 */
async function addScoutPay(tx: Tx, o: { orgId: string | null, today: string, weekOf: string, eras: Awaited<ReturnType<typeof scoutPayEras>> }) {
  const none = { payouts: [] as string[], lines: 0 }
  if (!scoutPayEver(o.eras)) return none
  const [org] = await tx.select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
  if (!org || (o.orgId && o.orgId !== org.id)) return none
  await workOutScoutPay(tx, org.id, o.eras, o.today)
  const by = Map.groupBy(await waitingScoutPay(tx, org.id), l => l.affiliateId)
  for (const [payee, waiting] of by) {
    let [open] = await tx.select({ id: payout.id, code: payout.code, amountPesewas: payout.amountPesewas }).from(payout)
      .where(and(eq(payout.organizationId, org.id), eq(payout.affiliateId, payee), eq(payout.status, 'owed'))).for('update').limit(1)
    const join = joinPayout(waiting, open?.amountPesewas ?? 0)
    if (!join.length) continue
    if (!open) {
      const [made] = (await tx.execute(sql`select count(*)::int as n from payout where week_of = ${o.weekOf}::date`)).rows as { n: number }[]
      const code = `PO-${o.weekOf.replaceAll('-', '')}-${String(made!.n + 1).padStart(2, '0')}`
      ;[open] = await tx.insert(payout).values({ organizationId: org.id, partnerOrganizationId: null, affiliateId: payee, code, weekOf: o.weekOf }).returning({ id: payout.id, code: payout.code, amountPesewas: payout.amountPesewas })
    }
    await putScoutPayOn(tx, open!.id, join.map(l => l.id))
    none.payouts.push(open!.code)
    none.lines += join.length
  }
  return none
}

/**
 * An affiliate payout's earnings follow it (#533, D228): paid with its date,
 * reference and who paid when it is paid; owed again when it isn't (a
 * reversal). Withholding stays on the payout, so they carry none themselves.
 * One payout, or every affiliate payout whose earnings disagree (null).
 */
export async function syncAffiliateEarnings(db: Db, payoutId: string | null) {
  await db.execute(sql`
    update affiliate_earning e set
      status = case when p.status = 'paid' then 'paid' else 'owed' end,
      paid_at = case when p.status = 'paid' then p.paid_at end,
      paid_by = case when p.status = 'paid' then p.paid_by end,
      reference = case when p.status = 'paid' then p.reference end,
      wht_rate_bp = 0, withheld_pesewas = 0
    from payout p
    where e.payout_id = p.id and p.affiliate_id is not null
      and (${payoutId}::uuid is null or p.id = ${payoutId}::uuid)
      and (e.status <> case when p.status = 'paid' then 'paid' else 'owed' end or e.paid_at is distinct from case when p.status = 'paid' then p.paid_at end)`)
}

/**
 * Who a payout pays, for withholding and the year so far (D216, D225, D228):
 * a partner; an affiliate that is a partner organisation (that organisation's
 * rate and year); or an affiliate that is a person (the individuals' rate).
 */
async function payeeOf(db: Db, p: { partnerOrganizationId: string | null, affiliateId: string | null }) {
  if (p.partnerOrganizationId) return { partnerId: p.partnerOrganizationId, affiliateId: null as string | null }
  const [a] = await db.select({ partnerId: affiliate.partnerOrganizationId }).from(affiliate).where(eq(affiliate.id, p.affiliateId!)).limit(1)
  return { partnerId: a?.partnerId ?? null, affiliateId: p.affiliateId }
}

/**
 * Withholding tax on an owed payout (#549, D216): the partner's kind (services
 * unless set), their rate once this year's payments to them pass the
 * threshold, rounded down. 82Brands is the payer for every host, so the year
 * counts every host's paid payouts to that payee, and its paid affiliate
 * earnings and payouts when it is an affiliate too (#568, D225, D228). A
 * person who is an affiliate is taxed at the individuals' rate.
 */
async function withholdOn(tx: Tx, payoutId: string, w: TaxSettings['withholding'], on: Array<'owed' | 'failed'> = ['owed']) {
  const [row] = await tx.select({ amount: payout.amountPesewas, partnerOrganizationId: payout.partnerOrganizationId, affiliateId: payout.affiliateId }).from(payout)
    .where(and(eq(payout.id, payoutId), inArray(payout.status, on))).for('update').limit(1)
  if (!row) return
  const payee = await payeeOf(tx, row)
  const year = await payeeYear(tx, payee, payoutId)
  const r = withholdingOn(row.amount, payee.partnerId ? { partnerId: payee.partnerId } : { individual: true }, year, w)
  // A person is filed as an individual (D216's individuals' rate), not as services. What was counted from checkout
  // is worked out again against the new amount (`creditPayout()`), so it never tops what's left (#67); a host's
  // subscription too (`takeSubscription()`, #731): every caller runs both next
  await tx.update(payout).set({ whtKind: r.kind, whtRateBp: r.rateBp, withheldPesewas: r.withheldPesewas, splitPesewas: 0, chargePesewas: 0 }).where(eq(payout.id, payoutId))
}

/**
 * Works out withholding again on a partner's owed payouts (D225), inside a
 * transaction that holds the payout list's lock: after the partner's affiliate
 * earnings are paid, so the year they pass the threshold reaches its payouts
 * before anyone pays them (Mark paid and Pay now check the amount shown).
 */
export async function rewithholdPartner(tx: Tx, partnerId: string) {
  const wht = (await getTaxSettings()).settings.withholding
  // Its own payouts and those of any affiliate that is this organisation (D228)
  const owed = await tx.select({ id: payout.id }).from(payout).where(and(eq(payout.status, 'owed'),
    sql`(${payout.partnerOrganizationId} = ${partnerId}::uuid or ${payout.affiliateId} in (select id from affiliate where partner_organization_id = ${partnerId}::uuid))`))
  for (const o of owed) {
    await withholdOn(tx, o.id, wht)
    const covered = await creditPayout(tx, o.id)
    if (covered) await trace({ action: 'payout.paid_at_checkout', subject: { type: 'payout', id: covered } })
    await takeSubscription(tx, o.id)
  }
}

/**
 * The same for one affiliate's payouts at every host: a person paid by hand
 * (D228), or an affiliate that is now someone else (`moved`, #747, D320),
 * where one whose transfer failed is owed again and counts too.
 */
export async function rewithholdAffiliate(tx: Tx, affiliateId: string, moved = false) {
  const wht = (await getTaxSettings()).settings.withholding
  const on: Array<'owed' | 'failed'> = moved ? ['owed', 'failed'] : ['owed']
  const owed = await tx.select({ id: payout.id }).from(payout).where(and(inArray(payout.status, on), eq(payout.affiliateId, affiliateId)))
  for (const o of owed) await withholdOn(tx, o.id, wht, on)
}

/** A host's payouts, open and failed first, then the latest paid, with their payee (a partner or an affiliate, D228; a scout, #1107, only for whoever may see what they earn) and whether pay now can reach them */
export async function listPayouts(orgId: string, o: { scouts: boolean }) {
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
    /** Already with the partner from checkout (#67) */
    splitPesewas: payout.splitPesewas,
    /** 82Brands' subscription taken off a host's own (#731) */
    chargePesewas: payout.chargePesewas,
    /** A share on one of its stops needs a look first (#67) */
    blocked: sql<boolean>`exists (select 1 from payment_split s join payout_item i on i.booking_line_id = s.booking_line_id where i.payout_id = ${payout.id} and s.status = 'unclear')`,
    method: payout.method,
    reference: payout.reference,
    failure: payout.failure,
    paidAt: payout.paidAt,
    partnerId: payout.partnerOrganizationId,
    affiliateId: payout.affiliateId,
    scout: isScouts,
    /** The payee's name: the partner's, or the affiliate's (D228) */
    partner: sql<string>`coalesce(${organization.name}, ${affiliate.name}, '')`,
    canTransfer: sql<boolean>`case when ${isHostsOwn} then ${hostPayoutAccount.recipientRef} is not null else coalesce(${partnerProfile.payoutRecipientRef}, ${affiliate.payoutRecipientRef}) is not null end`,
    stops: sql<number>`(select count(*)::int from payout_item i where i.payout_id = ${payout.id}) + (select count(*)::int from affiliate_earning e where e.payout_id = ${payout.id}) + (select count(*)::int from tip_reward t where t.payout_id = ${payout.id}) + (select count(*)::int from scout_pay_line s where s.payout_id = ${payout.id})`,
    oldestOn: sql<string | null>`least((select min(on_date)::text from payout_item i where i.payout_id = ${payout.id}), (select min(on_date)::text from affiliate_earning e where e.payout_id = ${payout.id}), (select min(on_date)::text from scout_pay_line s where s.payout_id = ${payout.id}))`
  }).from(payout)
    .leftJoin(organization, eq(organization.id, payout.partnerOrganizationId))
    .leftJoin(partnerProfile, eq(partnerProfile.organizationId, payout.partnerOrganizationId))
    .leftJoin(hostPayoutAccount, eq(hostPayoutAccount.organizationId, payout.partnerOrganizationId))
    .leftJoin(affiliate, eq(affiliate.id, payout.affiliateId))
    // A host's payout whose every stop came off again (#730) says nothing: it is used again by the next one
    .where(and(eq(payout.organizationId, orgId), sql`not (${isHostsOwn} and ${payout.amountPesewas} = 0 and ${payout.status} in ('owed', 'failed'))`, o.scouts ? undefined : sql`not ${isScouts}`))
    .orderBy(sql`case when ${payout.status} = 'paid' then 1 else 0 end`, desc(payout.weekOf), payout.code)
    .limit(200)
  return rows.map(({ scout, ...r }) => ({ ...r, payeeKind: (scout ? 'scout' : r.affiliateId ? 'affiliate' : r.partnerId === orgId ? 'host' : 'partner') as 'partner' | 'affiliate' | 'host' | 'scout', canTransfer: Boolean(r.canTransfer), blocked: Boolean(r.blocked), stops: Number(r.stops) }))
}

/** One payout's stops, for the page (an affiliate's: its earnings, one a booking, D228); another host's payout is not found */
export async function payoutItems(orgId: string, payoutId: string, o: { scouts: boolean }) {
  const p = await oneOf(orgId, payoutId)
  if (p.affiliateId && await getAdminDB().$count(scoutPayLine, eq(scoutPayLine.affiliateId, p.affiliateId)) > 0) {
    // Another payee than the host's to read: what a scout earns is 82Brands' own (#1107)
    if (!o.scouts) throw new PayoutError(404, 'Payout not found')
    return (await scoutPayLines(eq(scoutPayLine.payoutId, payoutId))).map(l => ({ kind: l.kind, bookingCode: l.bookingCode ?? '', label: l.words, onDate: l.onDate, units: 1, unitNetPesewas: l.amountPesewas, keepsPercent: 100, amountPesewas: l.amountPesewas, rateFromToday: false }))
  }
  if (p.affiliateId) {
    const [who] = await getAdminDB().select({ organiserId: affiliate.organiserId }).from(affiliate).where(eq(affiliate.id, p.affiliateId)).limit(1)
    const earned = await getAdminDB().select({ bookingCode: affiliateEarning.bookingCode, onDate: affiliateEarning.onDate, amountPesewas: affiliateEarning.amountPesewas })
      .from(affiliateEarning).where(eq(affiliateEarning.payoutId, payoutId)).orderBy(affiliateEarning.onDate, affiliateEarning.bookingCode)
    return earned.map(e => ({ kind: 'affiliate', bookingCode: e.bookingCode, label: who?.organiserId ? 'Share of a group trip' : 'Booking by their link', onDate: e.onDate, units: 1, unitNetPesewas: e.amountPesewas, keepsPercent: 100, amountPesewas: e.amountPesewas, rateFromToday: false })).concat(await tipLines(payoutId))
  }
  return await getAdminDB().select({
    kind: payoutItem.kind,
    bookingCode: payoutItem.bookingCode,
    label: payoutItem.label,
    onDate: payoutItem.onDate,
    units: payoutItem.units,
    unitNetPesewas: payoutItem.unitNetPesewas,
    keepsPercent: payoutItem.keepsPercent,
    amountPesewas: payoutItem.amountPesewas,
    rateFromToday: payoutItem.rateFromToday,
    /** A host's own stop (#730): its price and the taxes 82Brands pays out of it */
    grossPesewas: payoutItem.grossPesewas,
    taxesPesewas: payoutItem.taxesPesewas,
    /** 82Brands' commission on it (#731) */
    chargePercent: payoutItem.chargePercent,
    chargePesewas: payoutItem.chargePesewas
  }).from(payoutItem).where(and(eq(payoutItem.organizationId, orgId), eq(payoutItem.payoutId, payoutId))).orderBy(payoutItem.onDate, payoutItem.bookingCode)
}

/** GH₵ as the settings card says it */
const cedisWords = (p: number) => ruleValueWords({ key: 'cap', label: '', kind: 'number', unit: 'pesewas', min: 0, max: p }, p)

/** What's left to send: what's due, less withholding tax (D216), less what the partner has from checkout (#67) and a host's subscription (#731) */
const leftToPay = (p: { amountPesewas: number, withheldPesewas: number, splitPesewas: number, chargePesewas: number }) => p.amountPesewas - p.withheldPesewas - p.splitPesewas - p.chargePesewas
const leftSql = sql`${payout.amountPesewas} - ${payout.withheldPesewas} - ${payout.splitPesewas} - ${payout.chargePesewas}`

/**
 * Locks the payout, then refuses while a share its stops had at checkout is
 * unclear or not counted yet (#67), or, for a host's own (#730), when a stop on
 * it isn't owed exactly that any more. Settling a share takes the same lock, so
 * a payout is never paid beside a share nobody has seen.
 */
async function lockToPay(tx: Tx, id: string) {
  const [p] = (await tx.execute(sql`select organization_id, partner_organization_id = organization_id as own from payout where id = ${id}::uuid for update`)).rows as { organization_id: string, own: boolean | null }[]
  const why = await blockedOn(tx, id) ?? (p?.own ? await hostBlockedOn(tx, { id, organizationId: p.organization_id }, listWeek(accraDate()).upTo) : null)
  if (why) throw new PayoutError(409, why)
}

export class PayoutError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) { super(message) }
}

/** The payout, if it is this host's (404 otherwise, before anything else is said about it) */
/** Whose events a payout's are: what a scout is paid is for sys-admins, never the platform organisation's own team (D503) */
async function levelOf(id: string): Promise<{ level?: 'platform' }> {
  const [r] = await getAdminDB().select({ scout: isScouts }).from(payout).where(eq(payout.id, id)).limit(1)
  return r?.scout ? { level: 'platform' } : {}
}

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
  // An affiliate's earnings are paid in the same transaction as their payout (D228)
  const done = await getAdminDB().transaction(async (tx) => {
    await lockToPay(tx, id)
    const [row] = await tx.update(payout).set({ status: 'paid', method: 'manual', reference: o.reference, paidAt: new Date(), paidBy: o.by, failure: null })
      .where(and(eq(payout.id, id), inArray(payout.status, ['owed', 'failed']), sql`${leftSql} = ${o.expectPesewas}`, sql`${leftSql} > 0`))
      .returning({ code: payout.code })
    if (row && p.affiliateId) await syncAffiliateEarnings(tx, id)
    return row
  })
  if (!done) {
    throw new PayoutError(409, p.status === 'paid' ? 'This payout is already paid.' : leftToPay(p) !== o.expectPesewas ? 'The amount changed since you opened the list. Look again before marking it paid.' : `A payout that is ${p.status.replace('_', ' ')} can't be marked paid by hand.`)
  }
  await trace({ ...await levelOf(id), action: 'payout.marked_paid', userId: o.by, subject: { type: 'payout', id: p.code }, facts: { amountPesewas: p.amountPesewas, withheldPesewas: p.withheldPesewas, splitPesewas: p.splitPesewas, chargePesewas: p.chargePesewas, sentPesewas: leftToPay(p), reference: o.reference } })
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
  // D12's safety limit for one transfer, System → Payments (#659; GH₵20,000 by default): above it, pay by hand
  const cap = (await rulesNow(PAYSTACK_RULES)).transferCapPesewas
  if (leftToPay(p) > cap) throw new PayoutError(409, `Pay now stops at ${cedisWords(cap)} a transfer (D12). Pay this one by mobile money and mark it paid.`)
  // The payee's Paystack recipient: the partner's profile, or the affiliate's (D228)
  const [profile] = p.partnerOrganizationId === p.organizationId
    ? await getAdminDB().select({ ref: hostPayoutAccount.recipientRef, name: organization.name, usableFrom: hostPayoutAccount.usableFrom }).from(organization)
      .leftJoin(hostPayoutAccount, eq(hostPayoutAccount.organizationId, organization.id)).where(eq(organization.id, p.organizationId)).limit(1)
    : p.affiliateId
    ? await getAdminDB().select({ ref: affiliate.payoutRecipientRef, name: affiliate.name }).from(affiliate).where(eq(affiliate.id, p.affiliateId)).limit(1)
    : await getAdminDB().select({ ref: partnerProfile.payoutRecipientRef, name: organization.name, usableFrom: partnerProfile.payoutUsableFrom }).from(organization)
      .leftJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id)).where(eq(organization.id, p.partnerOrganizationId!)).limit(1)
  if (!profile?.ref) throw new PayoutError(409, p.affiliateId ? 'This affiliate or scout has no Paystack recipient yet: add it in System → Gift cards and codes → Affiliates, or System → Scouts\' pay.' : 'This partner or host has no mobile-money account registered for transfers yet.')
  // An account the partner changed itself waits before money goes to it (#67, D290)
  const usableFrom = 'usableFrom' in profile ? profile.usableFrom as Date | null : null
  if (usableFrom && usableFrom.getTime() > Date.now()) throw new PayoutError(409, `The ${p.partnerOrganizationId === p.organizationId ? 'host' : 'partner'} changed its payout account. It can be paid from ${usableFrom.toISOString().slice(0, 16).replace('T', ' ')} Ghana time. If you must pay sooner, ring them first and pay by mobile money.`)
  // Paystack's reference for this attempt: a new one after a failure, the same one if it is checked again
  const reference = service.generateReference('GH', p.code)
  const [claimed] = await getAdminDB().transaction(async (tx) => {
    await lockToPay(tx, id)
    // Read again under the lock: an affiliate that became someone else meanwhile is never paid at the old account (#747)
    if (p.affiliateId) {
      const [now] = await tx.select({ ref: affiliate.payoutRecipientRef }).from(affiliate).where(eq(affiliate.id, p.affiliateId)).limit(1)
      if (now?.ref !== profile.ref) throw new PayoutError(409, 'Their payout account changed since you opened the list. Look again before paying.')
    }
    return await tx.update(payout).set({ status: 'sending', method: 'paystack', reference, transferCode: null, failure: null, paidBy: o.by, sentAt: new Date() })
      .where(and(eq(payout.id, id), inArray(payout.status, ['owed', 'failed']), sql`${leftSql} = ${o.expectPesewas}`, sql`${leftSql} > 0`))
      .returning({ id: payout.id })
  })
  if (!claimed) throw new PayoutError(409, leftToPay(p) !== o.expectPesewas ? 'The amount changed since you opened the list. Look again before paying.' : `This payout is ${p.status.replace('_', ' ')}; it can't be sent now.`)
  // The partner gets what's due less withholding tax (D216), kept for GRA, and less what it had at checkout (#67)
  const r = await service.disburse({ recipientCode: profile.ref, amountPesewas: leftToPay(p), currency: 'GHS', reference, reason: `${brandLead(siteBrand())} payout ${p.code}`, country: 'GH', phone: '', network: '', recipientName: profile.name })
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
  await trace({ ...await levelOf(id), action: 'payout.sent', userId: o.by, subject: { type: 'payout', id: p.code }, outcome: status === 'failed' ? 'failure' : 'pending', facts: { amountPesewas: p.amountPesewas, reference, status, transferCode: r.providerTxId, failure } })
  return { code: p.code, status, failure }
}

/** Approves a transfer Paystack holds for the OTP (D25); the code is never logged or stored */
export async function approvePayout(orgId: string, id: string, o: { otp?: string, resend?: boolean, by: string }) {
  const service = usePayoutService()
  const p = await oneOf(orgId, id)
  if (p.status !== 'awaiting_otp' || !p.transferCode) throw new PayoutError(409, 'This payout is not waiting for a code.')
  const r = o.resend ? await service.resendOtp('GH', p.transferCode) : await service.finalizeOtp('GH', p.transferCode, o.otp!)
  await trace({ ...await levelOf(id), action: o.resend ? 'payout.otp_resent' : 'payout.otp_finalize', userId: o.by, subject: { type: 'payout', id: p.code }, outcome: r.success ? 'success' : 'failure', facts: { status: r.status, error: r.error ? safeSubject(r.error) : undefined } })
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
  // Its earnings follow it whatever happens below, even if an earlier sync was missed (D228)
  if (p.affiliateId) await syncAffiliateEarnings(db, p.id)
  const t = await usePayoutService().verify('GH', p.reference)
  let next: { status: string, failure: string | null, paidAt?: Date } | null = null
  const payable = leftToPay(p)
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
    if (moved && p.affiliateId) await syncAffiliateEarnings(db, p.id)
    if (moved) {
      if (next.status === 'failed' || (next.status === 'sending' && next.failure)) {
        await raiseAttention({ kind: 'payout_problem', key: `payout_problem:${p.code}:${t.status}:${p.reference}`, reference: p.code, amountPesewas: p.amountPesewas, detail: next.failure ?? 'A payout transfer needs a look.' })
      }
      await trace({ ...await levelOf(p.id), action: `payout.${next.status}`, userId: by ?? undefined, subject: { type: 'payout', id: p.code }, outcome: next.status === 'failed' ? 'failure' : 'success', facts: { amountPesewas: p.amountPesewas, paystack: t.status, failure: next.failure } })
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
      await raiseAttention({ kind: 'payout_problem', key: `payout_unknown:${reference}`, reference, detail: `Paystack sent a notice for payout transfer ${reference}, which no payout carries now (an earlier attempt). Check in Paystack whether the payee was paid twice.` })
      return 'payout reference matches no payout; raised'
    }
    return 'not ours'
  }
  if (p.method !== 'paystack' || p.reference !== reference) {
    await raiseAttention({ kind: 'payout_problem', key: `payout_hand:${reference ?? transferCode}`, reference: p.code, amountPesewas: p.amountPesewas, detail: `Paystack sent a notice for a transfer on ${p.code}, which is now marked paid by hand or sent again. Check in Paystack whether the payee was paid twice.` })
    return `payout ${p.code}: notice for an earlier transfer; raised`
  }
  const r = await checkPayout(null, p.id)
  return `payout ${r.code} ${r.status}`
}

/**
 * A partner's statement for a month (#46, PRD Payouts): every stop on a
 * payout whose day falls in the month, with what was owed, which payout it
 * is on and when that was paid. Booking codes and stops only, no guest names.
 * The host's own id gives what 82Brands pays it for its own stops (#730).
 */
export async function partnerStatement(orgId: string, partnerId: string, range: { from: string, to: string }) {
  const db = getAdminDB()
  const [names] = (await db.execute(sql`select (select name from organization where id = ${orgId}::uuid) as host, (select name from organization where id = ${partnerId}::uuid) as partner`)).rows as { host: string | null, partner: string | null }[]
  const own = partnerId === orgId
  const [link] = own ? [true] : (await db.execute(sql`select 1 from partnership where host_organization_id = ${orgId}::uuid and partner_organization_id = ${partnerId}::uuid`)).rows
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
    reference: payout.reference,
    grossPesewas: payoutItem.grossPesewas,
    taxesPesewas: payoutItem.taxesPesewas,
    chargePercent: payoutItem.chargePercent,
    chargePesewas: payoutItem.chargePesewas
  }).from(payoutItem).innerJoin(payout, eq(payout.id, payoutItem.payoutId))
    .where(and(eq(payoutItem.organizationId, orgId), eq(payout.partnerOrganizationId, partnerId), sql`${payoutItem.onDate} between ${range.from}::date and ${range.to}::date`))
    .orderBy(payoutItem.onDate, payoutItem.bookingCode)
  const owed = rows.reduce((n, r) => n + r.amountPesewas, 0)
  const paid = rows.filter(r => r.status === 'paid').reduce((n, r) => n + r.amountPesewas, 0)
  return {
    host: names.host ?? '',
    partner: names.partner,
    ...(own ? { payee: 'host' as const } : {}),
    ...range,
    rows: rows.map(r => ({ ...r, paidOn: r.status === 'paid' && r.paidAt ? accraDate(r.paidAt) : null, method: r.status === 'paid' ? r.method ?? 'split' : null, reference: r.status === 'paid' ? r.reference : null })),
    totals: { owedPesewas: owed, paidPesewas: paid, stillOwedPesewas: owed - paid },
    payouts: await statementPayouts([...new Set(rows.map(r => r.payout))])
  }
}

/** The payouts a statement's stops are on, with their withholding (#549, D216) */
async function statementPayouts(codes: string[]) {
  if (!codes.length) return []
  const rows = await getAdminDB().select({ code: payout.code, due: payout.amountPesewas, rate: payout.whtRateBp, withheld: payout.withheldPesewas, split: payout.splitPesewas, charge: payout.chargePesewas, status: payout.status }).from(payout).where(inArray(payout.code, codes)).orderBy(payout.code)
  const months = await getAdminDB().select({ code: payout.code, month: hostCharge.month, amountPesewas: hostChargeTake.amountPesewas }).from(hostChargeTake)
    .innerJoin(payout, eq(payout.id, hostChargeTake.payoutId)).innerJoin(hostCharge, eq(hostCharge.id, hostChargeTake.hostChargeId)).where(inArray(payout.code, codes)).orderBy(hostCharge.month)
  return rows.map(r => ({ code: r.code, charges: months.filter(m => m.code === r.code).map(m => ({ month: String(m.month).slice(0, 7), amountPesewas: m.amountPesewas })), duePesewas: r.due, whtRateBp: r.rate, withheldPesewas: r.withheld, splitPesewas: r.split, chargePesewas: r.charge, sentPesewas: r.due - r.withheld - r.split - r.charge, status: r.status }))
}

/**
 * An affiliate's statement for a month (#533, D171, D228): each of its
 * earnings on this host's bookings whose trip falls in the month, what it
 * earned, the payout it is on (or none yet) and when it was paid. Booking
 * codes only, never a guest. What a payout of this organisation paid them for
 * tips is there too (#1374), by the day it was given, so a month adds up to
 * what was paid. Another host's affiliate, or one with nothing
 * here, is not found. With no host (null), over every host: a tour
 * organiser's own (#992, D429), from 82Brands, who pays them.
 */
export async function affiliateStatement(orgId: string | null, affiliateId: string, range: { from: string, to: string }, o: { scouts: boolean } = { scouts: false }) {
  const db = getAdminDB()
  if (o.scouts && orgId && await db.$count(scoutPayLine, and(eq(scoutPayLine.affiliateId, affiliateId), eq(scoutPayLine.organizationId, orgId))) > 0) return await scoutStatement(orgId, affiliateId, range)
  const [names] = (await db.execute(sql`select (select name from organization where id = ${orgId}::uuid) as host, (select name from affiliate where id = ${affiliateId}::uuid) as affiliate, (select organiser_id is not null from affiliate where id = ${affiliateId}::uuid) as organiser,
    exists (select 1 from affiliate_earning e join booking b on b.id = e.booking_id where e.affiliate_id = ${affiliateId}::uuid and (${orgId}::uuid is null or b.organization_id = ${orgId}::uuid))
      or exists (select 1 from tip_reward r join payout p on p.id = r.payout_id where p.affiliate_id = ${affiliateId}::uuid and (${orgId}::uuid is null or p.organization_id = ${orgId}::uuid)) as here`)).rows as { host: string | null, affiliate: string | null, organiser: boolean | null, here: boolean }[]
  if (!names?.affiliate || !names.here) throw new PayoutError(404, 'No affiliate earnings at this host')
  const rows = (await db.execute(sql`
    select e.on_date::text as on_date, e.booking_code, e.amount_pesewas, e.status as earning_status, e.paid_at as earning_paid_at, e.reference as earning_reference,
      p.code as payout, p.status, p.paid_at, p.method, p.reference
    from affiliate_earning e join booking b on b.id = e.booking_id left join payout p on p.id = e.payout_id
    where e.affiliate_id = ${affiliateId}::uuid and (${orgId}::uuid is null or b.organization_id = ${orgId}::uuid) and e.on_date between ${range.from}::date and ${range.to}::date
    order by e.on_date, e.booking_code`)).rows as Array<Record<string, unknown>>
  const shares = rows.map((r) => {
    const onPayout = r.payout != null
    // Paid on its payout, or (before #533) marked paid by hand in System
    const paid = onPayout ? r.status === 'paid' : r.earning_status === 'paid'
    const paidAt = (onPayout ? r.paid_at : r.earning_paid_at) as Date | null
    return {
      onDate: String(r.on_date),
      bookingCode: String(r.booking_code),
      label: names.organiser ? 'Share of a group trip' : 'Booking by their link',
      kind: 'affiliate',
      units: 1,
      unitNetPesewas: Number(r.amount_pesewas),
      keepsPercent: 100,
      amountPesewas: Number(r.amount_pesewas),
      payout: onPayout ? String(r.payout) : '',
      status: onPayout ? String(r.status) : String(r.earning_status),
      paidOn: paid && paidAt ? accraDate(paidAt) : null,
      method: paid ? (onPayout ? (r.method as string | null) : 'manual') : null,
      reference: paid ? ((onPayout ? r.reference : r.earning_reference) as string | null) : null
    }
  })
  const tips = (await tipStatementRows(orgId, affiliateId, range)).map((r) => {
    const paid = r.status === 'paid'
    return { onDate: r.onDate, bookingCode: '', label: r.label, kind: 'tip', units: 1, unitNetPesewas: r.amountPesewas, keepsPercent: 100, amountPesewas: r.amountPesewas, payout: r.payout, status: r.status, paidOn: paid && r.paidAt ? accraDate(r.paidAt) : null, method: paid ? r.method : null, reference: paid ? r.reference : null }
  })
  const lines = [...shares, ...tips].sort((a, b) => a.onDate.localeCompare(b.onDate))
  const owed = lines.reduce((n, r) => n + r.amountPesewas, 0)
  const paid = lines.filter(r => r.paidOn).reduce((n, r) => n + r.amountPesewas, 0)
  return {
    host: orgId ? names.host ?? '' : '82Brands',
    partner: names.affiliate,
    payee: names.organiser ? 'organiser' as const : 'affiliate' as const,
    ...range,
    rows: lines,
    totals: { owedPesewas: owed, paidPesewas: paid, stillOwedPesewas: owed - paid },
    payouts: await statementPayouts([...new Set(lines.map(r => r.payout).filter(Boolean))])
  }
}

/** Pay-now transfers still `sending` 30 minutes after they were claimed: Josh looks (the five-minute payments sweep calls this) */
export async function sweepStuckPayouts() {
  const stuck = await getAdminDB().select({ code: payout.code, amountPesewas: payout.amountPesewas, reference: payout.reference }).from(payout)
    .where(and(eq(payout.status, 'sending'), sql`${payout.sentAt} < now() - interval '30 minutes'`)).limit(50)
  for (const s of stuck) {
    await raiseAttention({ kind: 'payout_problem', key: `payout_stuck:${s.reference}`, reference: s.code, amountPesewas: s.amountPesewas, detail: `Payout ${s.code} has been sending for over 30 minutes. Tap Check with Paystack on Back office → Payouts, or System → Scouts' pay for a scout's; don't pay it again by hand until Paystack says it failed.` })
  }
  return stuck.length
}

/** The months of subscription a host's payout has taken (#731), for the page; another host's payout is not found */
export async function payoutCharges(orgId: string, payoutId: string) {
  await oneOf(orgId, payoutId)
  return await chargesOn(getAdminDB(), payoutId)
}

/** A scout's statement for a month (#1107, D503): each line whose day is in it, with what earned it, and how it was paid. The partner's name, never a guest */
async function scoutStatement(orgId: string, affiliateId: string, range: { from: string, to: string }) {
  const [names] = (await getAdminDB().execute(sql`select (select name from organization where id = ${orgId}::uuid) as host, (select name from affiliate where id = ${affiliateId}::uuid) as scout`)).rows as { host: string, scout: string }[]
  const lines = (await scoutPayLines(and(eq(scoutPayLine.affiliateId, affiliateId), sql`${scoutPayLine.onDate} between ${range.from}::date and ${range.to}::date`)))
    .map(l => ({ onDate: l.onDate, bookingCode: l.bookingCode ?? '', label: l.words, kind: l.kind, units: 1, unitNetPesewas: l.amountPesewas, keepsPercent: 100, amountPesewas: l.amountPesewas, payout: l.payout ?? '', status: l.payoutStatus ?? 'owed', paidOn: l.paidOn, method: l.method, reference: l.reference })).reverse()
  const owed = lines.reduce((n, r) => n + r.amountPesewas, 0)
  const paid = lines.filter(r => r.paidOn).reduce((n, r) => n + r.amountPesewas, 0)
  return { host: names!.host, partner: names!.scout, payee: 'scout' as const, ...range, rows: lines, totals: { owedPesewas: owed, paidPesewas: paid, stillOwedPesewas: owed - paid }, payouts: await statementPayouts([...new Set(lines.map(r => r.payout).filter(Boolean))]) }
}
