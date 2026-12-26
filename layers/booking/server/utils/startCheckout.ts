import { and, desc, eq, sql } from 'drizzle-orm'
import { booking, bookingPayer, payment, paymentRefund } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { initializeCheckout } from '../../../payments/server/utils/paystack'
import { nextAttempt, nextCharge, paymentReference, receiptEmail } from '../../shared/utils/payments'
import { changesGaveBack } from './changesOwedBack'
import { splitDueNow } from './splitPayment'
import { BookingError } from './submitBooking'
import { raiseAttention } from './attention'
import { dropShares, keepShares, planShares } from './splitCheckout'
import { receivedFor } from './transfers'
import { bySubaccount } from '../../shared/utils/splitCheckout'
import { owedInAll } from '../../shared/utils/credit'

/**
 * What a payer is charged now, by Paystack or a gift card (#600): on a split
 * booking, what's due now (#548, D192: their deposit part while the deposit is
 * collected, else what's left of their share; never under the smallest
 * share), the amount the booking page's Pay shows; otherwise `nextCharge()`.
 * Null when there is nothing to pay.
 */
export async function chargeNow(tx: Parameters<typeof splitDueNow>[0], b: Parameters<typeof nextCharge>[0] & Parameters<typeof splitDueNow>[1] & { split: unknown }, payer: { id: string, number: number, sharePesewas: number | null }, payments: Parameters<typeof nextCharge>[2] & Parameters<typeof splitDueNow>[3], refunds: Parameters<typeof splitDueNow>[4]) {
  if (!b.split) return nextCharge(b, { id: payer.id, number: payer.number, sharePesewas: payer.sharePesewas }, payments, refunds, await changesGaveBack(tx, b.id))
  const now = await splitDueNow(tx, b, payer.number, payments, refunds)
  return now > 0 ? { amountPesewas: now, purpose: 'share' as const } : null
}

/** A checkout link stays good for reuse this long, so a second tap opens the same one */
export const CHECKOUT_REUSE_MINUTES = 30

/**
 * Guest checkout (#36, TRD Payments step 1): the amount is worked out from
 * the booking (`nextCharge()`), never taken from the request. Under a lock
 * on the booking: a booking awaiting payment must still be inside its hold;
 * a confirmed one pays its balance. A second tap within 30 minutes reuses the
 * open checkout instead of starting another, so a guest can't be charged
 * twice by tapping twice. Each new attempt is a `payment` row with its own
 * reference (`<code>-<attempt>`, or `-P<n>-` for other payers, D70) made
 * before Paystack is asked. Partners' shares, when they are paid at checkout
 * (#67, D290), are worked out here from the booking and kept with the payment.
 */
export async function startCheckout(code: string, opts: { payer: number, callbackUrl: string }) {
  const db = getAdminDB()
  const config = useRuntimeConfig()
  const secretKey = String(config.paystackSecretKey || '')
  if (!secretKey) throw new BookingError(503, 'Paystack is not configured')

  return db.transaction(async (tx) => {
    const [found] = await tx.select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
    if (!found) throw new BookingError(404, 'Booking not found')
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    const [{ now }] = (await tx.execute(sql`select now() as now`)).rows as Array<{ now: Date | string }>
    const dbNow = new Date(now).getTime()

    if (b!.status === 'awaiting_payment') {
      if (!b!.holdExpiresAt || b!.holdExpiresAt.getTime() <= dbNow) throw new BookingError(409, 'Your places were let go because the time to pay ran out. Book again to hold them.')
    }
    else if (b!.status === 'quoted') {
      // A quote is paid as it stands until its last day (#39, D81)
      if (!b!.quoteValidUntil || b!.quoteValidUntil < new Date(dbNow).toISOString().slice(0, 10)) throw new BookingError(409, `This quote ran out on ${b!.quoteValidUntil}. Ask for a new one.`)
      // A split quote has its own deadline (#534, D221): after it the group's shares go back
      if (b!.split && b!.holdExpiresAt && b!.holdExpiresAt.getTime() <= dbNow) throw new BookingError(409, 'The time to pay the shares ran out, so this quote has ended. Everyone who paid gets it back. Ask for a new one.')
    }
    // A cancelled booking on credit is still paid its charge, against its invoice (#632, D287)
    else if (b!.status === 'cancelled' && b!.cancelChargePesewas) { /* what's left of the charge, below */ }
    // A booking on credit waiting for its partner can be paid against its invoice too (#583, D254)
    else if (b!.status !== 'confirmed' && b!.status !== 'balance_due' && !(b!.onCreditAt && b!.status === 'awaiting_partner')) {
      throw new BookingError(409, b!.status === 'requested' ? 'This booking waits for a quote before it can be paid.' : 'There is nothing to pay on this booking.')
    }

    const [payer] = await tx.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b!.id), eq(bookingPayer.number, opts.payer))).limit(1)
    if (!payer) throw new BookingError(404, 'Payer not found')
    // Split payment (#101, D178): a share the organiser covered, or someone who dropped out, isn't asked for again
    if (payer.status !== 'due') throw new BookingError(409, 'This share is settled: there is nothing for you to pay.')
    if (b!.split && payer.sharePesewas == null) throw new BookingError(409, 'There is nothing to pay on this share.')
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, b!.id)).orderBy(desc(payment.createdAt))
    const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b!.id))
    // A booking on credit (#583, D254): everything left after Paystack and the bank transfers a sys-admin recorded, less what went or is going back (#844, D342)
    let credit: { amountPesewas: number, purpose: 'balance' } | null = null
    if (b!.onCreditAt) {
      const left = owedInAll(b!) - await receivedFor(tx, b!.id)
      if (left <= 0) throw new BookingError(409, 'There is nothing to pay on this booking.')
      credit = { amountPesewas: left, purpose: 'balance' }
    }
    const charge = credit ?? await chargeNow(tx, b!, payer, payments, refunds)
    if (!charge) throw new BookingError(409, 'There is nothing to pay on this booking.')

    const open = payments.find(p => p.payerId === payer.id && p.status === 'initialized' && p.authorizationUrl && !p.weatherChangeId && !p.stayOrderId
      && p.amountPesewas === charge.amountPesewas && p.purpose === charge.purpose
      && dbNow - p.createdAt.getTime() < CHECKOUT_REUSE_MINUTES * 60_000)
    if (open) return { reference: open.reference, authorizationUrl: open.authorizationUrl!, amountPesewas: open.amountPesewas, purpose: open.purpose, reused: true }

    const attempt = nextAttempt(payer.id, payments)
    const reference = paymentReference(b!.code, payer.number, attempt)
    const [row] = await tx.insert(payment).values({
      organizationId: b!.organizationId,
      bookingId: b!.id,
      payerId: payer.id,
      purpose: charge.purpose,
      attempt,
      reference,
      amountPesewas: charge.amountPesewas
    }).returning({ id: payment.id })

    // Inside the lock, so two taps at once can't open two checkouts. If Paystack refuses, nothing is kept
    const email = receiptEmail(payer.isOrganiser ? b!.contactEmail : payer.email, String(config.public.appContactEmail || process.env.NUXT_APP_CONTACT_EMAIL || ''), b!.code)
    if (!email) throw new BookingError(503, 'Checkout needs NUXT_APP_CONTACT_EMAIL for guests who gave no email')
    let shares = await planShares(tx, b!, { chargePesewas: charge.amountPesewas, completes: charge.purpose === 'full' || charge.purpose === 'balance' })
    await keepShares(tx, b!.organizationId, row!.id, shares)
    const ask = { amountPesewas: charge.amountPesewas, email, reference, bookingCode: b!.code, callbackUrl: opts.callbackUrl }
    const res = await initializeCheckout({ ...ask, split: bySubaccount(shares) }, secretKey).catch(async (err: unknown) => {
      // Paystack said no to a checkout with shares (a 4xx, so nothing was made): a partner's account must never stop a guest paying.
      // Ask again without them; the partner is paid from the list, and Josh is told
      const status = (err as { statusCode?: number, response?: { status?: number } })?.response?.status ?? (err as { statusCode?: number })?.statusCode ?? 0
      if (!shares.length || status < 400 || status >= 500) throw err
      await dropShares(tx, row!.id)
      shares = []
      const plain = await initializeCheckout(ask, secretKey)
      await raiseAttention({ kind: 'payout_problem', key: `split_refused:${b!.code}`, bookingCode: b!.code, reference, detail: 'Paystack refused to split this payment with a partner, so all of it comes to us and the partner is paid from the Monday list. Check the partner\'s subaccount in Paystack.' })
      return plain
    })
    await tx.update(payment).set({ authorizationUrl: res.authorizationUrl }).where(eq(payment.id, row!.id))
    await logAuditEvent({ category: 'payment', action: 'payment.checkout_started', targetType: 'booking', targetId: b!.code, details: JSON.stringify({ reference, amountPesewas: charge.amountPesewas, purpose: charge.purpose, ...(shares.length ? { partnersPesewas: shares.reduce((n, s) => n + s.amountPesewas, 0) } : {}) }) })
    return { reference, authorizationUrl: res.authorizationUrl, amountPesewas: charge.amountPesewas, purpose: charge.purpose, reused: false }
  })
}
