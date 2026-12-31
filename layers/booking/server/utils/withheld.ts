import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { withheldMonths, type WithheldCell } from '../../shared/utils/withheld'

/**
 * What was withheld each month (#555, D216), for Finance to remit to GRA:
 * paid payouts by the month they were paid (every host, partners' and
 * affiliates', #533, D228) and affiliate earnings marked paid by hand (not on
 * a payout) by the month they were marked paid, per payee. An affiliate that
 * is a partner organisation is that organisation (one payee, D225); one that
 * is a person is its own. Only payments that had tax withheld: what was due
 * on them is what the tax was taken on. Payees and amounts only: never a
 * booking, a guest or a payout's reference. The month is Accra's (GMT).
 */
export async function withheldMonthly(range: { from: string, to: string }) {
  const db = getAdminDB()
  const from = `${range.from}-01`
  const to = `${range.to}-01`
  const r = await db.execute(sql`
    with paid as (
      -- A payout pays a partner, or an affiliate (#533, D228): one that is a partner organisation is that organisation
      select to_char(p.paid_at at time zone 'UTC', 'YYYY-MM') as month,
        case when p.partner_organization_id is null and pa.partner_organization_id is null then 'affiliate' else 'partner' end as kind,
        coalesce(p.partner_organization_id, pa.partner_organization_id, pa.id)::text as payee_id,
        p.id::text as payment, p.amount_pesewas as due, p.withheld_pesewas as withheld, p.wht_rate_bp as rate
      from payout p left join affiliate pa on pa.id = p.affiliate_id where p.status = 'paid' and p.withheld_pesewas > 0
        and p.paid_at >= ${from}::date and p.paid_at < (${to}::date + interval '1 month')
      union all
      -- One affiliate payment marks several earnings paid at one moment with one reference: one payment
      select to_char(e.paid_at at time zone 'UTC', 'YYYY-MM'), case when a.partner_organization_id is null then 'affiliate' else 'partner' end,
        coalesce(a.partner_organization_id::text, a.id::text), a.id::text || ':' || coalesce(e.reference, '') || '@' || date_trunc('minute', e.paid_at)::text,
        e.amount_pesewas, e.withheld_pesewas, e.wht_rate_bp
      from affiliate_earning e join affiliate a on a.id = e.affiliate_id where e.status = 'paid' and e.payout_id is null and e.withheld_pesewas > 0
        and e.paid_at >= ${from}::date and e.paid_at < (${to}::date + interval '1 month')
    )
    select p.month, p.kind, p.payee_id, coalesce(o.name, af.name, 'Unknown payee') as payee, coalesce(o.tax_id, af.tax_id) as tin, count(distinct p.payment)::int as payments,
      sum(p.due)::bigint as due, sum(p.withheld)::bigint as withheld, array_agg(distinct p.rate) as rates,
      p.kind = 'affiliate' and exists (select 1 from scout_pay_line s where s.affiliate_id::text = p.payee_id) as scout
    from paid p
      left join organization o on p.kind = 'partner' and o.id::text = p.payee_id
      left join affiliate af on p.kind = 'affiliate' and af.id::text = p.payee_id
    group by p.month, p.kind, p.payee_id, o.name, af.name, o.tax_id, af.tax_id`)
  const cells: WithheldCell[] = (r.rows as Array<Record<string, unknown>>).map(x => ({
    month: String(x.month),
    payeeKind: x.kind as WithheldCell['payeeKind'],
    payeeId: String(x.payee_id),
    scout: x.scout === true,
    payee: String(x.payee),
    tin: x.tin == null ? null : String(x.tin),
    payments: Number(x.payments),
    duePesewas: Number(x.due),
    withheldPesewas: Number(x.withheld),
    ratesBp: ((x.rates as number[] | null) ?? []).map(Number).sort((a, b) => a - b)
  }))
  const months = (await db.execute(sql`select to_char(m, 'YYYY-MM') as month from generate_series(${from}::date, ${to}::date, interval '1 month') m`)).rows.map(x => String((x as { month: string }).month))
  return withheldMonths(months, cells)
}
