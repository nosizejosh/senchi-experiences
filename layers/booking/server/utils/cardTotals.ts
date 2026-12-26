import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { feeByMonth } from './monthlyTotals'
import { cardMonths, markAddsUp, type CardMonth } from '../../shared/utils/cardTotals'

/**
 * Gift card monthly totals (#538, D170, D227), from the card ledger: every
 * movement of a balance is an entry, dated by when it happened (Accra's
 * month, GMT). A card expires in the month of its use-by date with whatever
 * it holds (counted once that day has passed); a card with no end date never
 * does. Held at a month's end is each card's balance from its entries up to
 * then, for cards still valid after that month (this month and later: still
 * valid today). A refund to a buyer that Paystack turns down is taken back
 * from refunds to buyers (and its taxes from taxes refunded) in the month it
 * was turned down; refunded back is only booking refunds. The month before
 * the range is read too, so the first month can be checked. Totals only.
 */
export async function cardMonthly(range: { from: string, to: string }): Promise<CardMonth[]> {
  const db = getAdminDB()
  const from = `${range.from}-01`
  const before = new Date(Date.UTC(Number(range.from.slice(0, 4)), Number(range.from.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7)
  const to = `${range.to}-01`
  const r = await db.execute(sql`
    with months as (select to_char(m, 'YYYY-MM') as month, m::date as starts, (m + interval '1 month')::date as next from generate_series(${from}::date - interval '1 month', ${to}::date, interval '1 month') m),
    moves as (
      select to_char(e.created_at at time zone 'UTC', 'YYYY-MM') as month,
        count(*) filter (where e.kind = 'issue' and g.source = 'sale')::int as cards_sold,
        coalesce(sum(e.amount_pesewas) filter (where e.kind = 'issue' and g.source = 'sale'), 0)::bigint as sold,
        coalesce(sum(e.amount_pesewas) filter (where e.kind = 'issue' and g.source = 'referral'), 0)::bigint as rewards,
        coalesce(-sum(e.amount_pesewas) filter (where e.kind = 'spend'), 0)::bigint as spent,
        -- Booking refunds back onto a card carry the refund; one without is Paystack turning a buyer refund down
        coalesce(sum(e.amount_pesewas) filter (where e.kind = 'refund_back' and e.refund_id is not null), 0)::bigint as refunded_back,
        coalesce(-sum(e.amount_pesewas) filter (where e.kind = 'buyer_refund' or (e.kind = 'refund_back' and e.refund_id is null)), 0)::bigint as to_buyers,
        coalesce(sum(case when e.kind = 'buyer_refund' then ct.taxes when e.kind = 'refund_back' and e.refund_id is null then -ct.taxes else 0 end), 0)::bigint as taxes_refunded
      from gift_card_entry e join gift_card g on g.id = e.gift_card_id
      cross join lateral (select coalesce(sum((t->>'amountPesewas')::int), 0) as taxes from jsonb_array_elements(coalesce(g.tax_breakdown->'taxes', '[]'::jsonb)) t) ct
      group by 1),
    taxed as (
      -- Cards taxed at their sale (D215): the taxes inside the price, by the month the card was issued
      select to_char(g.issued_at at time zone 'UTC', 'YYYY-MM') as month,
        coalesce(sum((select coalesce(sum((t->>'amountPesewas')::int), 0) from jsonb_array_elements(coalesce(g.tax_breakdown->'taxes', '[]'::jsonb)) t)), 0)::bigint as taxes
      from gift_card g where g.tax_breakdown is not null and g.issued_at is not null group by 1),
    expired as (
      select to_char(g.valid_until, 'YYYY-MM') as month, count(*)::int as cards, coalesce(sum(g.balance_pesewas), 0)::bigint as pesewas
      from gift_card g where g.valid_until < current_date and g.valid_until <> '9999-12-31' and g.balance_pesewas > 0 and g.status in ('active', 'frozen') group by 1),
    held as (
      select m.month, coalesce(sum(b.bal), 0)::bigint as pesewas from months m
      left join lateral (
        select sum(e.amount_pesewas) as bal from gift_card g join gift_card_entry e on e.gift_card_id = g.id
        where e.created_at < m.next and g.valid_until >= least(m.next, current_date) group by g.id) b on true
      group by m.month)
    select m.month, coalesce(mv.cards_sold, 0) as cards_sold, coalesce(mv.sold, 0) as sold, coalesce(tx.taxes, 0) as taxes, coalesce(mv.rewards, 0) as rewards,
      coalesce(mv.spent, 0) as spent, coalesce(mv.refunded_back, 0) as refunded_back, coalesce(mv.to_buyers, 0) as to_buyers, coalesce(mv.taxes_refunded, 0) as taxes_refunded,
      coalesce(ex.cards, 0) as expired_cards, coalesce(ex.pesewas, 0) as expired, coalesce(h.pesewas, 0) as held
    from months m left join moves mv using (month) left join taxed tx using (month) left join expired ex using (month) left join held h using (month)
    order by m.month`)
  const fee = await feeByMonth()
  return markAddsUp(before, cardMonths(
    (r.rows as Array<Record<string, unknown>>).map(x => String(x.month)),
    (r.rows as Array<Record<string, unknown>>).map(x => ({
      month: String(x.month),
      cardsSold: Number(x.cards_sold),
      soldPesewas: Number(x.sold),
      saleTaxesPesewas: Number(x.taxes),
      rewardsPesewas: Number(x.rewards),
      spentPesewas: Number(x.spent),
      refundedBackPesewas: Number(x.refunded_back),
      refundedToBuyersPesewas: Number(x.to_buyers),
      taxesRefundedPesewas: Number(x.taxes_refunded),
      cardsExpired: Number(x.expired_cards),
      expiredPesewas: Number(x.expired),
      heldPesewas: Number(x.held),
      saleFeesPesewas: Math.round(Number(x.sold) * fee(String(x.month)))
    }))
  ))
}
