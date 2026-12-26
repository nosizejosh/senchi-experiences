import { asc, eq, sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { totalsRows, type TotalsCell } from '../../shared/utils/totals'
import { settingChange } from '~~/server/database/schema'
import { rulesFrom, rulesKey } from '../../../shared/shared/utils/ruleSettings'
import { feeInMonth, feeRate, PAYSTACK_RULES } from '../../shared/utils/termsFeesRules'

/**
 * Monthly totals by occasion (#47, D125; PRD Reports): counts and cedis
 * only, never a guest's details, for Finance to copy into Money OS
 * (`hub/experiences`). Each figure is dated the way Finance reads it:
 *
 * - bookings and guests: bookings made that month that took a payment;
 * - takings: payments Paystack confirmed that month, and companies' bank
 *   transfers by the day they reached the account (#726, D319), also given
 *   apart (`transfers`): Paystack takes no fee on those, nor on what was paid
 *   with gift cards (`giftCards`, #802, D370): it took it when they were sold;
 * - refunds: refunds Paystack paid out that month (`processed_at`, set once),
 *   and transfers 82Brands paid back by the day they left; one reversed (never
 *   ours, or the bank sent it back) counts nowhere;
 * - partners owed: stops on a payout whose trip day fell that month (#46):
 *   the Monday list adds a month's last days on the following Monday;
 * - partners paid: payout stops on payouts paid that month;
 * - the host owed and paid (#730, D328): the same two for its own stops, which
 *   82Brands pays it for; apart from partners, and off what is kept;
 * - commission (#731, D329): 82Brands' share of those stops, already off what the
 *   host is owed; subscription: the month's charge less what was written off (#806), on the month's total only;
 * - affiliates owed: affiliates' earnings whose trip day fell that month,
 *   whether or not they are on a payout yet (#609, D228); they come off kept;
 * - affiliates paid: those earnings by the day they were paid (an earning
 *   follows its payout; one paid by hand carries its own date).
 *
 * The month is Accra's (GMT). Fees and what we kept are worked out from
 * these in `totalsRows()`.
 */
export async function monthlyTotals(orgId: string, range: { from: string, to: string }) {
  const db = getAdminDB()
  const from = `${range.from}-01`
  const to = `${range.to}-01`
  const r = await db.execute(sql`
    with months as (select to_char(m, 'YYYY-MM') as month from generate_series(${from}::date, ${to}::date, interval '1 month') m),
    made as (
      select to_char(b.created_at at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme, count(*)::int as bookings, sum(b.guests)::int as guests
      from booking b where b.organization_id = ${orgId}::uuid
        and (exists (select 1 from payment p where p.booking_id = b.id and p.status = 'success')
          or exists (select 1 from bank_transfer t where t.booking_id = b.id and t.status = 'received' and t.direction = 'in'))
      group by 1, 2),
    -- Companies' bank transfers, in and paid back, by the day they reached or left the account (#726, D319)
    transfer as (
      select to_char(x.received_on, 'YYYY-MM') as month, b.theme_slug as theme, x.direction, x.amount_pesewas,
        round(x.amount_pesewas::numeric * (select coalesce(sum((t->>'amountPesewas')::int), 0) from jsonb_array_elements(coalesce(b.tax_breakdown->'taxes', '[]'::jsonb)) t) / nullif(b.total_pesewas, 0)) as taxes
      from bank_transfer x join booking b on b.id = x.booking_id
      where x.organization_id = ${orgId}::uuid and x.status = 'received'),
    by_bank as (
      select month, theme, sum(amount_pesewas)::bigint as pesewas from transfer where direction = 'in' group by 1, 2),
    -- Paid with a gift card (#802, D370): in takings, with no Paystack fee now
    by_card as (
      select to_char(p.paid_at at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme, sum(p.amount_pesewas)::bigint as pesewas
      from payment p join booking b on b.id = p.booking_id
      where p.organization_id = ${orgId}::uuid and p.status = 'success' and p.method = 'gift_card' and p.paid_at is not null
      group by 1, 2),
    taken as (
      select month, theme, sum(pesewas)::bigint as pesewas from (
        select to_char(p.paid_at at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme, p.amount_pesewas as pesewas
        from payment p join booking b on b.id = p.booking_id
        where p.organization_id = ${orgId}::uuid and p.status = 'success' and p.paid_at is not null
        union all select month, theme, amount_pesewas from transfer where direction = 'in'
      ) x group by 1, 2),
    refunded as (
      select month, theme, sum(pesewas)::bigint as pesewas from (
        select to_char(coalesce(r.processed_at, r.updated_at) at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme, r.amount_pesewas + r.rounded_up_pesewas as pesewas
        from payment_refund r join booking b on b.id = r.booking_id
        where r.organization_id = ${orgId}::uuid and r.status = 'processed'
        union all select month, theme, amount_pesewas from transfer where direction = 'out'
      ) x group by 1, 2),
    taxed as (
      -- Each payment carries its booking's share of taxes (#549, D215): amount × the booking's taxes / its total; refunds take theirs back
      select month, theme, sum(pesewas)::bigint as pesewas from (
        select to_char(p.paid_at at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme,
          round(p.amount_pesewas::numeric * (select coalesce(sum((t->>'amountPesewas')::int), 0) from jsonb_array_elements(coalesce(b.tax_breakdown->'taxes', '[]'::jsonb)) t) / nullif(b.total_pesewas, 0)) as pesewas
        from payment p join booking b on b.id = p.booking_id
        where p.organization_id = ${orgId}::uuid and p.status = 'success' and p.paid_at is not null
          -- A card taxed at its sale (D215, a setting) carries its taxes there, not again when it's spent
          and not exists (select 1 from gift_card g where g.id = p.gift_card_id and g.tax_breakdown is not null)
        union all
        select to_char(coalesce(r.processed_at, r.updated_at) at time zone 'UTC', 'YYYY-MM'), b.theme_slug,
          -round(r.amount_pesewas::numeric * (select coalesce(sum((t->>'amountPesewas')::int), 0) from jsonb_array_elements(coalesce(b.tax_breakdown->'taxes', '[]'::jsonb)) t) / nullif(b.total_pesewas, 0))
        from payment_refund r join booking b on b.id = r.booking_id join payment rp on rp.id = r.payment_id
        where r.organization_id = ${orgId}::uuid and r.status = 'processed'
          -- A refund of a payment that carried no taxes here (a card taxed at its sale) takes none back
          and not exists (select 1 from gift_card g where g.id = rp.gift_card_id and g.tax_breakdown is not null)
        union all
        select month, theme, case direction when 'in' then taxes else -taxes end from transfer
      ) x where pesewas is not null group by 1, 2),
    owed as (
      select to_char(i.on_date, 'YYYY-MM') as month, b.theme_slug as theme, sum(i.amount_pesewas)::bigint as pesewas
      from payout_item i join booking_line l on l.id = i.booking_line_id join booking b on b.id = l.booking_id
      where i.organization_id = ${orgId}::uuid and i.gross_pesewas is null
      group by 1, 2),
    paid as (
      select to_char(po.paid_at at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme, sum(i.amount_pesewas)::bigint as pesewas
      from payout_item i join payout po on po.id = i.payout_id join booking_line l on l.id = i.booking_line_id join booking b on b.id = l.booking_id
      where i.organization_id = ${orgId}::uuid and po.status = 'paid' and i.gross_pesewas is null
      group by 1, 2),
    host_owed as (
      select to_char(i.on_date, 'YYYY-MM') as month, b.theme_slug as theme, sum(i.amount_pesewas)::bigint as pesewas, coalesce(sum(i.charge_pesewas), 0)::bigint as commission
      from payout_item i join booking_line l on l.id = i.booking_line_id join booking b on b.id = l.booking_id
      where i.organization_id = ${orgId}::uuid and i.gross_pesewas is not null
      group by 1, 2),
    host_paid as (
      select to_char(po.paid_at at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme, sum(i.amount_pesewas)::bigint as pesewas
      from payout_item i join payout po on po.id = i.payout_id join booking_line l on l.id = i.booking_line_id join booking b on b.id = l.booking_id
      where i.organization_id = ${orgId}::uuid and po.status = 'paid' and i.gross_pesewas is not null
      group by 1, 2),
    aff_owed as (
      select to_char(e.on_date, 'YYYY-MM') as month, b.theme_slug as theme, sum(e.amount_pesewas)::bigint as pesewas
      from affiliate_earning e join booking b on b.id = e.booking_id
      where b.organization_id = ${orgId}::uuid
      group by 1, 2),
    aff_paid as (
      select to_char(e.paid_at at time zone 'UTC', 'YYYY-MM') as month, b.theme_slug as theme, sum(e.amount_pesewas)::bigint as pesewas
      from affiliate_earning e join booking b on b.id = e.booking_id
      where b.organization_id = ${orgId}::uuid and e.status = 'paid' and e.paid_at is not null
      group by 1, 2),
    keys as (
      select month, theme from made union select month, theme from taken union select month, theme from refunded
      union select month, theme from owed union select month, theme from paid union select month, theme from taxed
      union select month, theme from aff_owed union select month, theme from aff_paid union select month, theme from host_owed union select month, theme from host_paid)
    select k.month, k.theme,
      coalesce(made.bookings, 0) as bookings, coalesce(made.guests, 0) as guests,
      coalesce(taken.pesewas, 0) as takings, coalesce(by_bank.pesewas, 0) as transfers, coalesce(by_card.pesewas, 0) as gift_cards, coalesce(refunded.pesewas, 0) as refunds,
      coalesce(owed.pesewas, 0) as owed, coalesce(paid.pesewas, 0) as paid, coalesce(taxed.pesewas, 0) as taxes,
      coalesce(aff_owed.pesewas, 0) as aff_owed, coalesce(aff_paid.pesewas, 0) as aff_paid,
      coalesce(host_owed.pesewas, 0) as host_owed, coalesce(host_paid.pesewas, 0) as host_paid, coalesce(host_owed.commission, 0) as commission
    from keys k join months using (month)
      left join made using (month, theme) left join taken using (month, theme) left join by_bank using (month, theme) left join by_card using (month, theme) left join refunded using (month, theme)
      left join owed using (month, theme) left join paid using (month, theme) left join taxed using (month, theme)
      left join aff_owed using (month, theme) left join aff_paid using (month, theme)
      left join host_owed using (month, theme) left join host_paid using (month, theme)
    order by k.month, k.theme`)
  const cells: TotalsCell[] = (r.rows as Record<string, unknown>[]).map(x => ({
    month: String(x.month),
    theme: String(x.theme),
    bookings: Number(x.bookings),
    guests: Number(x.guests),
    takingsPesewas: Number(x.takings),
    transfersPesewas: Number(x.transfers),
    giftCardsPesewas: Number(x.gift_cards),
    refundsPesewas: Number(x.refunds),
    partnersOwedPesewas: Number(x.owed),
    partnersPaidPesewas: Number(x.paid),
    taxesPesewas: Number(x.taxes),
    affiliatesOwedPesewas: Number(x.aff_owed),
    affiliatesPaidPesewas: Number(x.aff_paid),
    hostOwedPesewas: Number(x.host_owed),
    hostPaidPesewas: Number(x.host_paid),
    commissionPesewas: Number(x.commission)
  }))
  const months = (await db.execute(sql`select to_char(m, 'YYYY-MM') as month from generate_series(${from}::date, ${to}::date, interval '1 month') m`)).rows.map(x => String((x as { month: string }).month))
  const subscriptions = new Map(((await db.execute(sql`select to_char(month, 'YYYY-MM') as month, amount_pesewas - written_off_pesewas as amount_pesewas from host_charge where organization_id = ${orgId}::uuid and month between ${from}::date and ${to}::date`)).rows as { month: string, amount_pesewas: number }[]).map(x => [x.month, Number(x.amount_pesewas)]))
  return totalsRows(months, cells, await feeByMonth(), month => subscriptions.get(month) ?? 0)
}

/** Paystack's fee in force in each month (#659): a change never restates a month already copied into Money OS */
export async function feeByMonth(): Promise<(month: string) => number> {
  const changes = (await getAdminDB().select({ at: settingChange.createdAt, after: settingChange.after }).from(settingChange).where(eq(settingChange.key, rulesKey(PAYSTACK_RULES))).orderBy(asc(settingChange.createdAt)))
    .map(c => ({ at: c.at.toISOString(), fee: feeRate(rulesFrom(PAYSTACK_RULES, c.after)) }))
  return month => feeInMonth(month, changes)
}
