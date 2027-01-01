import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { totalsRows, type TotalsCell, type TotalsRow } from '../../../booking/shared/utils/totals'
import { feeByMonth } from '../../../booking/server/utils/monthlyTotals'
import { bookingMarginPesewas, type MarginLine } from '../../../booking/shared/utils/platformHome'
import type { Dates } from '../../shared/measures/sums'

/**
 * The money the rules test, for any dates (#1087, D431, D370). It is Reports'
 * own: each figure is dated as `monthlyTotals()` dates it, the fee and what is
 * kept come from its `totalsRows()`, month by month and host by host, so over
 * whole months the two give the same pesewas. `scripts/measures-check.mjs`
 * compares them. Change one, change the other. The one difference is inside a
 * month: Reports puts a subscription on the month's last day.
 */
export interface Money { spentPesewas: number, takingsPesewas: number, refundsPesewas: number, keptPesewas: number, taxesPesewas: number, partnersOwedPesewas: number, hostOwedPesewas: number }

const taxesOf = (amount: SQL) => sql`round(${amount}::numeric * (select coalesce(sum((t->>'amountPesewas')::int), 0) from jsonb_array_elements(coalesce(b.tax_breakdown->'taxes', '[]'::jsonb)) t) / nullif(b.total_pesewas, 0))`
const taxedAtSale = (card: SQL) => sql`exists (select 1 from gift_card g where g.id = ${card} and g.tax_breakdown is not null)`

/** Each host's Reports row for each month the dates touch, counting only the days inside them */
async function rowsFor(orgId: string | null, { from, to }: Dates): Promise<TotalsRow[]> {
  const host = (col: SQL) => orgId ? sql`and ${col} = ${orgId}::uuid` : sql``
  const db = getAdminDB()
  const paidDay = sql`(p.paid_at at time zone 'UTC')::date`
  const backDay = sql`(coalesce(r.processed_at, r.updated_at) at time zone 'UTC')::date`
  const r = await db.execute(sql`
    select org, to_char(day, 'YYYY-MM') as month, kind, sum(pesewas)::bigint as pesewas from (
      select p.organization_id as org, ${paidDay} as day, 'takings' as kind, p.amount_pesewas::numeric as pesewas from payment p where p.status = 'success' and p.paid_at is not null ${host(sql`p.organization_id`)}
      union all select p.organization_id, ${paidDay}, 'gift_cards', p.amount_pesewas from payment p where p.status = 'success' and p.method = 'gift_card' and p.paid_at is not null ${host(sql`p.organization_id`)}
      union all select x.organization_id, x.received_on, unnest(case x.direction when 'in' then array['takings', 'transfers'] else array['refunds'] end), x.amount_pesewas from bank_transfer x where x.status = 'received' ${host(sql`x.organization_id`)}
      union all select r.organization_id, ${backDay}, 'refunds', r.amount_pesewas + r.rounded_up_pesewas from payment_refund r where r.status = 'processed' ${host(sql`r.organization_id`)}
      union all select p.organization_id, ${paidDay}, 'taxes', ${taxesOf(sql`p.amount_pesewas`)} from payment p join booking b on b.id = p.booking_id
        where p.status = 'success' and p.paid_at is not null and not ${taxedAtSale(sql`p.gift_card_id`)} ${host(sql`p.organization_id`)}
      union all select r.organization_id, ${backDay}, 'taxes', -${taxesOf(sql`r.amount_pesewas`)} from payment_refund r join booking b on b.id = r.booking_id join payment rp on rp.id = r.payment_id
        where r.status = 'processed' and not ${taxedAtSale(sql`rp.gift_card_id`)} ${host(sql`r.organization_id`)}
      union all select x.organization_id, x.received_on, 'taxes', (case x.direction when 'in' then 1 else -1 end) * ${taxesOf(sql`x.amount_pesewas`)} from bank_transfer x join booking b on b.id = x.booking_id where x.status = 'received' ${host(sql`x.organization_id`)}
      union all select i.organization_id, i.on_date, case when i.gross_pesewas is null then 'partners_owed' else 'host_owed' end, i.amount_pesewas from payout_item i where true ${host(sql`i.organization_id`)}
      union all select b.organization_id, e.on_date, 'affiliates_owed', e.amount_pesewas from affiliate_earning e join booking b on b.id = e.booking_id where true ${host(sql`b.organization_id`)}
      -- A subscription is a whole month's: each day of it carries its part, so a window has as many as it has months, and a whole month Reports' own
      union all select c.organization_id, greatest(c.month, ${from}::date), 'subscription', round((c.amount_pesewas - c.written_off_pesewas)::numeric
          * (least(m.ends, ${to}::date) - greatest(c.month, ${from}::date) + 1) / (m.ends - c.month + 1))
        from host_charge c cross join lateral (select (c.month + make_interval(months => 1))::date - 1 as ends) m where m.ends >= ${from}::date and c.month <= ${to}::date ${host(sql`c.organization_id`)}
    ) x where pesewas is not null and day between ${from}::date and ${to}::date group by 1, 2, 3`)
  const rows = r.rows as Array<{ org: string, month: string, kind: string, pesewas: string | number }>
  const byHost = Map.groupBy(rows, x => x.org)
  const fee = await feeByMonth()
  return [...byHost.values()].flatMap((mine) => {
    const months = [...new Set(mine.map(x => x.month))].sort()
    const sum = (month: string, kind: string) => mine.filter(x => x.month === month && x.kind === kind).reduce((n, x) => n + Number(x.pesewas), 0)
    const cells: TotalsCell[] = months.map(month => ({
      month, theme: 'every', bookings: 0, guests: 0, partnersPaidPesewas: 0,
      takingsPesewas: sum(month, 'takings'), transfersPesewas: sum(month, 'transfers'), giftCardsPesewas: sum(month, 'gift_cards'), refundsPesewas: sum(month, 'refunds'),
      taxesPesewas: sum(month, 'taxes'), partnersOwedPesewas: sum(month, 'partners_owed'), affiliatesOwedPesewas: sum(month, 'affiliates_owed'), hostOwedPesewas: sum(month, 'host_owed')
    }))
    return totalsRows(months, cells, fee, month => sum(month, 'subscription')).filter(x => x.theme === 'all')
  })
}

/** What guests spent and what is kept of it, for one host or every one */
export async function moneyFor(orgId: string | null, dates: Dates): Promise<Money> {
  const rows = await rowsFor(orgId, dates)
  const sum = (k: 'takingsPesewas' | 'refundsPesewas' | 'keptPesewas' | 'taxesPesewas' | 'partnersOwedPesewas' | 'hostOwedPesewas') => rows.reduce((n, r) => n + r[k], 0)
  return { spentPesewas: sum('takingsPesewas') - sum('refundsPesewas'), takingsPesewas: sum('takingsPesewas'), refundsPesewas: sum('refundsPesewas'), keptPesewas: sum('keptPesewas'), taxesPesewas: sum('taxesPesewas'), partnersOwedPesewas: sum('partnersOwedPesewas'), hostOwedPesewas: sum('hostOwedPesewas') }
}

/**
 * What sponsors of hunts paid 82Brands (#1338, D526), by the day it reached
 * the account, without the taxes its invoice says are in it. 82Brands' own
 * sale: in no host's row, and not in what guests spent.
 */
export async function sponsorsPaid({ from, to }: Dates): Promise<number> {
  const r = await getAdminDB().execute(sql`
    select coalesce(sum(s.funds_pesewas - coalesce((select sum((t->>'amountPesewas')::int) from sponsor_invoice i, jsonb_array_elements(i.content->'taxes') t where i.hunt_sponsor_id = s.id and i.voided_at is null), 0)), 0)::bigint as pesewas
    from hunt_sponsor s where s.received_on between ${from}::date and ${to}::date`)
  return Number((r.rows[0] as { pesewas: string | number }).pesewas)
}

/** The campaigns on links the app itself makes: a group's invite, its trip card, a trip open to join, and our other address (docs/code/42) */
export const OUR_LINKS = ['group-invite', 'group-plan', 'open-trip', 'wedeygo']

/** A booking by the day its first money came in, by Paystack, card or bank, as Home dates margin (D188). One that ended before its trip isn't one */
export interface PaidBooking {
  id: string, day: string, onDate: string, nights: number | null, companyId: string | null, groupId: string | null, hunt: boolean, channel: string | null, campaign: string | null
  /** The same guest's, as a number for this answer only: no phone or email leaves the database */
  person: number | null
}
export async function paidBookings(upTo: string): Promise<PaidBooking[]> {
  const r = await getAdminDB().execute(sql`
    with firsts as (
      select booking_id, min(at) as at from (
        select booking_id, paid_at as at from payment where status = 'success' and paid_at is not null
        union all select booking_id, received_on::timestamp at time zone 'UTC' from bank_transfer where status = 'received' and direction = 'in'
      ) x group by booking_id)
    select b.id, (f.at at time zone 'UTC')::date::text as day, b.on_date::text as on_date, b.nights, b.corporate_account_id as company, b.group_plan_id as grp,
      exists (select 1 from hunt h where h.group_id = b.group_plan_id) as hunt,
      -- An assistant's booking came by the assistant, whatever the link said; one of our own links (a friend's invite, our other address) is direct
      case when b.created_via = 'agent' then 'agent' when b.campaign in (${sql.join(OUR_LINKS.map(c => sql`${c}`), sql`, `)}) then null else nullif(b.source, '') end as channel, nullif(b.campaign, '') as campaign,
      case when coalesce(b.contact_phone, b.contact_email) is null then null else dense_rank() over (order by coalesce(nullif(regexp_replace(b.contact_phone, '\D', '', 'g'), ''), lower(b.contact_email))) end as person
    from firsts f join booking b on b.id = f.booking_id
    where b.status not in ('cancelled', 'refunded', 'expired') and (f.at at time zone 'UTC')::date <= ${upTo}::date`)
  return (r.rows as Array<Record<string, unknown>>).map(x => ({
    id: String(x.id), day: String(x.day), onDate: String(x.on_date), nights: x.nights == null ? null : Number(x.nights), companyId: (x.company as string | null) ?? null, groupId: (x.grp as string | null) ?? null,
    hunt: x.hunt === true, channel: (x.channel as string | null) ?? null, campaign: (x.campaign as string | null) ?? null, person: x.person == null ? null : Number(x.person)
  }))
}

/**
 * What is kept on each booking: Home's margin on its partners' stops (D188),
 * and its host's own stops less their taxes and what the host is paid for
 * them. A host not paid from the payout list (D328) is paid nothing here, so
 * all of its own stop is kept, as Reports' Kept has it.
 */
export async function keptOn(ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map()
  const which = sql`any(${sql.param(`{${ids.join(',')}}`)}::uuid[])`
  const [bookings, lines] = await Promise.all([
    getAdminDB().execute(sql`select b.id, b.status, b.discount_pesewas, coalesce((select sum((t->>'amountPesewas')::int) from jsonb_array_elements(coalesce(b.tax_breakdown->'taxes', '[]'::jsonb)) t), 0) as taxes from booking b where b.id = ${which}`),
    getAdminDB().execute(sql`select l.booking_id, nullif(l.supplier_organization_id, l.organization_id) as partner, l.status, l.units, l.amount_pesewas, l.unit_net_pesewas, l.net_pesewas,
      (select sum(i.amount_pesewas) from payout_item i where i.booking_line_id = l.id and i.gross_pesewas is not null) as host_paid from booking_line l where l.booking_id = ${which}`)
  ])
  const n = (v: unknown) => v == null ? null : Number(v)
  const byBooking = Map.groupBy(lines.rows as Array<Record<string, unknown>>, l => String(l.booking_id))
  return new Map((bookings.rows as Array<{ id: string, status: string, discount_pesewas: number, taxes: string | number }>).map((b) => {
    const mine = (byBooking.get(b.id) ?? []).map(l => ({ supplierOrganizationId: (l.partner as string | null) ?? null, status: String(l.status), units: n(l.units), amountPesewas: n(l.amount_pesewas), unitNetPesewas: n(l.unit_net_pesewas), netPesewas: n(l.net_pesewas), hostPaid: n(l.host_paid) ?? 0 }))
    const priced = mine.filter(l => !['declined', 'cancelled', 'to_price'].includes(l.status) && l.amountPesewas)
    const all = priced.reduce((x, l) => x + l.amountPesewas!, 0)
    const own = priced.filter(l => !l.supplierOrganizationId).reduce((x, l) => x + l.amountPesewas! - Number(b.taxes) * l.amountPesewas! / all - l.hostPaid, 0)
    return [b.id, bookingMarginPesewas(b.status, mine satisfies MarginLine[], Number(b.discount_pesewas)) + Math.round(own)]
  }))
}

/** What partners will be owed for stops in some dates that are over and on no payout yet: they join one the Monday after (D124), so the newest Kept leaves them out, as Reports' does */
export async function notListedYet(orgId: string | null, { from, to }: Dates): Promise<number> {
  const r = await getAdminDB().execute(sql`
    select coalesce(sum(coalesce(l.net_pesewas, l.units * l.unit_net_pesewas)), 0)::bigint as n from booking_line l join booking b on b.id = l.booking_id
    where l.supplier_organization_id <> l.organization_id and l.on_date between ${from}::date and ${to}::date and l.status in ('held', 'accepted', 'quoted') and b.status in ('confirmed', 'balance_due', 'paid', 'completed')
      and not exists (select 1 from payout_item i where i.booking_line_id = l.id) ${orgId ? sql`and l.organization_id = ${orgId}::uuid` : sql``}`)
  return Number((r.rows[0] as { n: string }).n)
}

/** What came in and went back for each booking in some dates, with its stops: what refunds by partner are worked out from */
export async function bookingsMoney(orgId: string | null, { from, to }: Dates) {
  const host = (col: SQL) => orgId ? sql`and ${col} = ${orgId}::uuid` : sql``
  const r = await getAdminDB().execute(sql`
    with money as (
      select booking_id, sum(taken) as taken, sum(back) as back from (
        select p.booking_id, p.amount_pesewas as taken, 0 as back from payment p where p.status = 'success' and (p.paid_at at time zone 'UTC')::date between ${from}::date and ${to}::date ${host(sql`p.organization_id`)}
        union all select x.booking_id, case x.direction when 'in' then x.amount_pesewas else 0 end, case x.direction when 'out' then x.amount_pesewas else 0 end from bank_transfer x where x.status = 'received' and x.received_on between ${from}::date and ${to}::date ${host(sql`x.organization_id`)}
        union all select r.booking_id, 0, r.amount_pesewas + r.rounded_up_pesewas from payment_refund r where r.status = 'processed' and (coalesce(r.processed_at, r.updated_at) at time zone 'UTC')::date between ${from}::date and ${to}::date ${host(sql`r.organization_id`)}
      ) x group by booking_id)
    select m.booking_id, m.taken::bigint as taken, m.back::bigint as back, (b.status in ('cancelled', 'refunded') and b.cancel_reason = 'guest') as by_guest, nullif(l.supplier_organization_id, l.organization_id) as partner, coalesce(l.amount_pesewas, 0) as amount, l.status
    from money m join booking b on b.id = m.booking_id join booking_line l on l.booking_id = m.booking_id`)
  return [...Map.groupBy(r.rows as Array<Record<string, unknown>>, x => String(x.booking_id)).values()].map(ls => ({
    byGuest: ls[0]!.by_guest === true, takenPesewas: Number(ls[0]!.taken), refundedPesewas: Number(ls[0]!.back),
    stops: ls.map(l => ({ partner: (l.partner as string | null) ?? null, amountPesewas: Number(l.amount), is: l.status === 'declined' ? 'declined' as const : l.status === 'cancelled' ? 'off' as const : 'on' as const }))
  }))
}

export const inDates = (day: string, d: Dates) => day >= d.from && day <= d.to
