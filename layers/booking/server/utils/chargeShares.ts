import { and, eq, sql } from 'drizzle-orm'
import { booking, payment } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { COMPANY_RULES } from '../../shared/utils/companyRules'
import { byHandEnded } from '../../shared/utils/credit'
import { accraDate } from '../../shared/utils/payouts'
import { ownStops } from './hostStops'
import { partnerSharesIf } from './payoutList'
import { transfersPesewas } from './transfers'
import { CorporateError } from './corporate'

/**
 * The partners' and host's shares of a charge a company paid by bank, on a
 * cancelled booking Finance settles by hand (#921, D394). The app can't tell
 * whether they were paid by hand too, so nothing joins the payout list until
 * a sys-admin says so: with a tick as the transfer is recorded, or by itself
 * when the money was in before the booking was cancelled. Said once, for the
 * whole booking (`booking.charge_shares_at`). It pays nobody: the list does,
 * and a person pays from it.
 */
type Booking = typeof booking.$inferSelect

export interface ChargeShares {
  /** On the list, or joining it when it is next built */
  listed: boolean
  /** How the tick starts (System → Bookings) */
  startsOn: boolean
  /** What each partner's terms keep, by partner; `null` when a stop has no rate yet. None when the booking also had a card or mobile money payment: those join the list without this */
  partners: { name: string, amountPesewas: number | null }[]
  /** The host's own stops, with all its terms keep in; less when the charge is less. 0 when 82Brands doesn't pay it from the list */
  hostPesewas: number
  /** Payouts its stops are on already */
  payouts: string[]
}

const payoutsOf = async (db: Pick<ReturnType<typeof getAdminDB>, 'execute'>, bookingId: string) =>
  (await db.execute(sql`select distinct p.code from payout_item i join booking_line l on l.id = i.booking_line_id join payout p on p.id = i.payout_id where l.booking_id = ${bookingId}::uuid order by p.code`)).rows.map(r => String((r as { code: string }).code))

/** What the host would be paid from the list for a cancelled booking settled by hand, were its shares on it (#921): with all its terms keep in */
const hostShareIf = async (orgId: string, bookingId: string) =>
  (await ownStops(getAdminDB(), orgId, accraDate(), bookingId)).owed.reduce((n, s) => n + s.amountPesewas, 0)

/** What the Company card shows, or null when the booking has no such charge */
export async function chargeSharesOf(b: Booking): Promise<ChargeShares | null> {
  if (b.cancelReason !== 'guest') return null
  const byCard = getAdminDB().select({ id: payment.id }).from(payment).where(and(eq(payment.bookingId, b.id), eq(payment.status, 'success'))).limit(1)
  const [partners, hostPesewas, payouts, rules] = await Promise.all([byCard.then(p => p.length ? [] : partnerSharesIf(b.id)), hostShareIf(b.organizationId, b.id), payoutsOf(getAdminDB(), b.id), rulesNow(COMPANY_RULES)])
  return { listed: !!b.chargeSharesAt, startsOn: rules.bankShares === 'on', partners, hostPesewas, payouts }
}

/**
 * Puts the shares on the payout list, or takes them off before any stop has
 * joined a payout. The route checks who may. Under the booking's lock, and
 * off under the list's too, so a build can't take a stop in between.
 */
export async function setChargeShares(orgId: string, code: string, on: boolean, by: string) {
  const changed = await getAdminDB().transaction(async (tx) => {
    if (!on) await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
    const [found] = (await tx.execute(sql`select id from booking where code = ${code} and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string }>
    if (!found) throw new CorporateError(404, 'Booking not found')
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    if (!byHandEnded({ onCredit: !!b!.onCreditAt, status: b!.status, chargePesewas: b!.cancelChargePesewas }) || b!.cancelReason !== 'guest') throw new CorporateError(409, 'Only a booking on credit that its guest cancelled, and Finance settles by hand, has shares to put on the list.')
    if (!!b!.chargeSharesAt === on) return false
    if (on && await transfersPesewas(tx, b!.id) <= 0) throw new CorporateError(409, 'The company has nothing in by bank on this booking. Record the charge first.')
    if (!on) {
      const at = await payoutsOf(tx, b!.id)
      if (at.length) throw new CorporateError(409, `A stop of this booking is on ${at.join(' and ')} already. If it was paid by hand, mark that payout paid with the reference you used.`)
    }
    await tx.update(booking).set({ chargeSharesAt: on ? new Date() : null }).where(eq(booking.id, b!.id))
    return true
  })
  if (changed) await logAuditEvent({ userId: by, category: 'payment', action: on ? 'booking.charge_shares_listed' : 'booking.charge_shares_taken_off', targetType: 'booking', targetId: code, details: '{}' })
  return { listed: on }
}
