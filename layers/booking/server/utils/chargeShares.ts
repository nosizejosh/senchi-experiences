import { and, eq, sql } from 'drizzle-orm'
import { booking, payment } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { COMPANY_RULES } from '../../shared/utils/companyRules'
import { byHandEnded } from '../../shared/utils/credit'
import { accraDate } from '../../shared/utils/payouts'
import { ownStops } from './hostStops'
import { listedShares, lockList, partnerSharesIf, takeSharesOff } from './payoutList'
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
  /** How the tick starts: as System → Bookings says, but off once some of the company's money is in, as whoever recorded that has answered already */
  startsOn: boolean
  /** What each partner's terms keep, by partner; `null` when a stop has no rate yet. None when the booking also had a card or mobile money payment: those join the list without this */
  partners: { name: string, amountPesewas: number | null }[]
  /** The host's own stops, with all its terms keep in; less when the charge is less. 0 when 82Brands doesn't pay it from the list */
  hostPesewas: number
  /** Payouts its shares are on already; `open` while still to pay, so they can come off */
  payouts: { code: string, open: boolean }[]
  /** The host was paid on these before more of the charge came in: what is missing is paid by hand */
  hostBefore: string[]
}

/** What the host would be paid from the list for a cancelled booking settled by hand, were its shares on it (#921): with all its terms keep in */
const hostShareIf = async (orgId: string, bookingId: string) =>
  (await ownStops(getAdminDB(), orgId, accraDate(), bookingId)).owed.reduce((n, s) => n + s.amountPesewas, 0)

/** What the Company card shows, or null when the booking has no such charge */
export async function chargeSharesOf(b: Booking): Promise<ChargeShares | null> {
  if (b.cancelReason !== 'guest') return null
  const byCard = getAdminDB().select({ id: payment.id }).from(payment).where(and(eq(payment.bookingId, b.id), eq(payment.status, 'success'))).limit(1)
  const [partners, hostPesewas, shares, rules, banked] = await Promise.all([byCard.then(p => p.length ? [] : partnerSharesIf(b.id)), hostShareIf(b.organizationId, b.id), listedShares(getAdminDB(), b.id), rulesNow(COMPANY_RULES), transfersPesewas(getAdminDB(), b.id)])
  const payouts = [...new Map(shares.map(s => [s.code, { code: s.code, open: s.open }])).values()]
  return { listed: !!b.chargeSharesAt, startsOn: rules.bankShares === 'on' && banked <= 0, partners, hostPesewas, payouts, hostBefore: [...new Set(shares.filter(s => s.hostBefore).map(s => s.code))] }
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
/**
 * Nothing of the company's money is left on the booking, or Finance said no:
 * its shares come off the list, and off any payout still to pay. Under the
 * list's lock and the booking's. Null when they weren't on it.
 */
export async function clearShares(tx: Tx, b: Pick<Booking, 'id' | 'chargeSharesAt'>) {
  if (!b.chargeSharesAt) return null
  await tx.update(booking).set({ chargeSharesAt: null }).where(eq(booking.id, b.id))
  return await takeSharesOff(tx, b.id)
}

/** Its line in the history, after the change is saved; `why` when nobody asked for it */
export const auditSharesOff = async (by: string, code: string, r: Awaited<ReturnType<typeof clearShares>>, why?: string) => {
  if (r) await logAuditEvent({ userId: by, category: 'payment', action: 'booking.charge_shares_taken_off', targetType: 'booking', targetId: code, details: JSON.stringify({ ...(why ? { reason: r.left.length ? `${why}. Already sent or paid: ${r.left.join(' and ')}` : why } : {}), ...(r.off.length ? { reference: r.off[0] } : {}) }) })
}

/**
 * Puts the shares on the payout list, or takes them off, and off any payout
 * still to pay: a wrong tick is put right before anyone is paid. The route
 * checks who may. Off takes the list's lock first, so a build can't take a
 * stop in between.
 */
export async function setChargeShares(orgId: string, code: string, on: boolean, by: string) {
  const done = await getAdminDB().transaction(async (tx) => {
    if (!on) await lockList(tx)
    const [found] = (await tx.execute(sql`select id from booking where code = ${code} and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string }>
    if (!found) throw new CorporateError(404, 'Booking not found')
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    if (!byHandEnded({ onCredit: !!b!.onCreditAt, status: b!.status, chargePesewas: b!.cancelChargePesewas }) || b!.cancelReason !== 'guest') throw new CorporateError(409, 'Only a booking on credit that its guest cancelled, and Finance settles by hand, has shares to put on the list.')
    if (!!b!.chargeSharesAt === on) return { changed: false, off: null }
    if (on && await transfersPesewas(tx, b!.id) <= 0) throw new CorporateError(409, 'The company has nothing in by bank on this booking. Record the charge first.')
    if (!on) {
      const gone = (await listedShares(tx, b!.id)).filter(s => !s.open).map(s => s.code)
      if (gone.length) throw new CorporateError(409, `A share of this charge was sent or paid on ${[...new Set(gone)].join(' and ')}, so it can't come off the list.`)
      return { changed: true, off: await clearShares(tx, b!) }
    }
    await tx.update(booking).set({ chargeSharesAt: new Date() }).where(eq(booking.id, b!.id))
    return { changed: true, off: null }
  })
  if (done.changed && on) await logAuditEvent({ userId: by, category: 'payment', action: 'booking.charge_shares_listed', targetType: 'booking', targetId: code, details: '{}' })
  await auditSharesOff(by, code, done.off)
  return { listed: on }
}
