import { eq, sql } from 'drizzle-orm'
import { affiliate } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { getCodeSettings } from '../../../booking/server/utils/codeSettings'
import { KEPT_NOTHING } from '../../../booking/server/utils/referrals'
import { payeeYear } from '../../../booking/server/utils/payeeYear'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { withholdingOn } from '../../../catalogue/shared/utils/tax'
import { earningsView, type EarningRow, type EarningsView } from '../../shared/utils/organiserEarnings'

/** Their row among the affiliates, or null before they have one */
export async function shareRowOf(organiserId: string): Promise<{ id: string, hasAccount: boolean } | null> {
  const [a] = await getAdminDB().select({ id: affiliate.id, ref: affiliate.payoutRecipientRef }).from(affiliate).where(eq(affiliate.organiserId, organiserId)).limit(1)
  return a ? { id: a.id, hasAccount: !!a.ref } : null
}

export interface OrganiserEarnings extends EarningsView {
  /** Withholding tax that comes off the next payment, sent to GRA for them */
  taxPesewas: number
  minPesewas: number
  /** Whether 82Brands has their mobile money to pay to */
  hasAccount: boolean
}

/**
 * An organiser's own earnings (#992, D429): every booking that carries their
 * row and stands, with what each earned once it was worked out. A request, a
 * quote or a hold isn't a booking yet and one that ended earned nothing, so
 * neither shows. Codes and titles; never a guest, a rate, a margin, a net rate
 * or what the booking came to.
 */
export async function organiserEarnings(organiserId: string, paused: boolean): Promise<OrganiserEarnings> {
  const db = getAdminDB()
  const [row, { settings }] = await Promise.all([shareRowOf(organiserId), getCodeSettings()])
  const today = ghanaToday()
  // Paused, it goes out however small (`addAffiliateEarnings()`)
  const min = paused ? 0 : settings.affiliate.minPayoutPesewas
  if (!row) return { ...earningsView([], today, min), taxPesewas: 0, minPesewas: min, hasAccount: false }
  const rows = (await db.execute(sql`
    select b.code, b.on_date::text as date,
      coalesce(e.on_date, (select max(l.on_date) from booking_line l where l.booking_id = b.id), b.on_date)::text as last_day,
      case when g.organiser_id = ${organiserId}::uuid then coalesce(nullif(g.plan->>'name', ''), t.name) else t.name end as title,
      g.organiser_id is distinct from ${organiserId}::uuid as by_page,
      case when e.id is null and ${KEPT_NOTHING} then 0 else e.amount_pesewas end as amount, case when e.payout_id is null and e.status = 'paid' then e.paid_at end as hand_paid,
      p.status as payout_status, p.paid_at as payout_paid,
      exists (select 1 from payment_refund r where r.booking_id = b.id and r.status = 'processed') as part_refunded
    from booking b
      left join affiliate_earning e on e.booking_id = b.id and e.affiliate_id = b.affiliate_id
      left join payout p on p.id = e.payout_id
      left join group_plan g on g.id = b.group_plan_id
      left join theme t on t.slug = b.theme_slug
    where b.affiliate_id = ${row.id}::uuid and (e.id is not null or b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'))
    order by b.on_date desc, b.code`)).rows as Array<{ code: string, date: string, last_day: string, title: string | null, by_page: boolean, amount: number | null, hand_paid: Date | string | null, payout_status: string | null, payout_paid: Date | string | null, part_refunded: boolean }>
  const on = (d: Date | string | null) => d ? new Date(d).toISOString().slice(0, 10) : null
  const view = earningsView(rows.map((r): EarningRow => ({
    code: r.code, title: r.title ?? 'A trip', byPage: r.by_page, date: r.date, lastDay: r.last_day, amountPesewas: r.amount == null ? null : Number(r.amount),
    partRefunded: r.part_refunded, payout: r.payout_status ? { status: r.payout_status, paidOn: on(r.payout_paid) } : null, paidOn: on(r.hand_paid)
  })), today, min)
  const tax = view.next ? withholdingOn(view.next.amountPesewas, { individual: true }, await payeeYear(db, { affiliateId: row.id }), (await getTaxSettings()).settings.withholding).withheldPesewas : 0
  return { ...view, taxPesewas: tax, minPesewas: min, hasAccount: row.hasAccount }
}
