import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { withheldMonths, type WithheldCell } from '../../shared/utils/withheld'

/**
 * What was withheld each month (#555, D216), for Finance to remit to GRA:
 * paid payouts by the month they were paid (every host) and affiliate
 * earnings by the month they were marked paid, per payee. An affiliate that
 * is a partner organisation is that organisation (one payee, D225); one that
 * is a person is its own. Payees and amounts only: never a booking, a guest
 * or a payout's reference. The month is Accra's (GMT).
 */
export async function withheldMonthly(range: { from: string, to: string }) {
  const db = getAdminDB()
  const from = `${range.from}-01`
  const to = `${range.to}-01`
  const r = await db.execute(sql`
    with paid as (
      select to_char(p.paid_at at time zone 'UTC', 'YYYY-MM') as month, 'partner' as kind, p.partner_organization_id::text as payee_id,
        p.amount_pesewas as due, p.withheld_pesewas as withheld, p.wht_rate_bp as rate
      from payout p where p.status = 'paid' and p.paid_at is not null
      union all
      select to_char(e.paid_at at time zone 'UTC', 'YYYY-MM'), case when a.partner_organization_id is null then 'affiliate' else 'partner' end,
        coalesce(a.partner_organization_id::text, a.id::text), e.amount_pesewas, e.withheld_pesewas, e.wht_rate_bp
      from affiliate_earning e join affiliate a on a.id = e.affiliate_id where e.status = 'paid' and e.paid_at is not null
    ),
    -- Payments, not earnings: an affiliate's month of earnings marked paid together is one payment
    counted as (
      select month, kind, payee_id, count(*)::int as payments from (
        select to_char(p.paid_at at time zone 'UTC', 'YYYY-MM') as month, 'partner' as kind, p.partner_organization_id::text as payee_id, p.id::text as one from payout p where p.status = 'paid' and p.paid_at is not null
        union
        select to_char(e.paid_at at time zone 'UTC', 'YYYY-MM'), case when a.partner_organization_id is null then 'affiliate' else 'partner' end, coalesce(a.partner_organization_id::text, a.id::text), coalesce(e.reference, '') || '@' || e.paid_at::text
        from affiliate_earning e join affiliate a on a.id = e.affiliate_id where e.status = 'paid' and e.paid_at is not null
      ) x group by 1, 2, 3
    )
    select p.month, p.kind, p.payee_id, coalesce(o.name, af.name, 'Unknown payee') as payee, c.payments,
      sum(p.due)::bigint as due, sum(p.withheld)::bigint as withheld,
      array_agg(distinct p.rate) filter (where p.withheld > 0) as rates
    from paid p join counted c using (month, kind, payee_id)
      left join organization o on p.kind = 'partner' and o.id::text = p.payee_id
      left join affiliate af on p.kind = 'affiliate' and af.id::text = p.payee_id
    where p.month between ${range.from} and ${range.to}
    group by p.month, p.kind, p.payee_id, o.name, af.name, c.payments`)
  const cells: WithheldCell[] = (r.rows as Array<Record<string, unknown>>).map(x => ({
    month: String(x.month),
    payeeKind: x.kind as WithheldCell['payeeKind'],
    payeeId: String(x.payee_id),
    payee: String(x.payee),
    payments: Number(x.payments),
    duePesewas: Number(x.due),
    withheldPesewas: Number(x.withheld),
    ratesBp: ((x.rates as number[] | null) ?? []).map(Number).sort((a, b) => a - b)
  }))
  const months = (await db.execute(sql`select to_char(m, 'YYYY-MM') as month from generate_series(${from}::date, ${to}::date, interval '1 month') m`)).rows.map(x => String((x as { month: string }).month))
  return withheldMonths(months, cells)
}
