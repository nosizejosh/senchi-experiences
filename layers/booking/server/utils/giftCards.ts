import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { activityAlert, booking, bookingPayer, giftCard, giftCardEntry, moneyAttention, payment, paymentRefund } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { resendInstance } from '~~/server/utils/drivers'
import { ghanaMobile, gsmText, sendSms } from '~~/server/utils/sms'
import { normaliseAddress, safeSubject } from '~~/server/utils/outbox'
import { findRefund, initializeCheckout, refundOnce, RefundUnclear, type RefundOutcome, type VerifyTransactionResult } from '../../../payments/server/utils/paystack'
import { NO_END, buyerRefundable, cardAmountOk, cardPays, cardTerms, giftCardCode, SPEND_MESSAGE, spendRefusal } from '../../shared/utils/codes'
import { nextAttempt, paymentReference, receiptEmail } from '../../shared/utils/payments'
import { cedis, ghanaDate, ghs, receiptSettings } from '../../shared/utils/receipt'
import { getCodeSettings } from './codeSettings'
import { lockCard, moveBalance } from './giftCardLedger'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { guestTaxes, taxBreakdown, type TaxBreakdown } from '../../../catalogue/shared/utils/tax'
import { ghanaToday } from '../../shared/utils/cancel'
import { attentionRecipients, raiseAttention } from './attention'
import { BookingError } from './submitBooking'
import { advanceAfterPayment, refundIfOwed, refundOrganiserPlace } from './settleCharge'
import { chargeNow } from './startCheckout'
import { queueReceipt } from './receipts'
import { refundPayment } from './refundPayment'
import { brandLead } from '../../../themes/shared/utils/siteBrand'


// ---------------------------------------------------------------------------
// The card's own page: /gift/<token>, a signed link like the booking's (D69)
// ---------------------------------------------------------------------------

function key(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Gift cards are not configured' })
  return createHmac('sha256', secret).update('senchi-gift-card-link-v1').digest()
}
const sign = (id: string) => createHmac('sha256', key()).update(`gift:${id}`).digest('base64url').slice(0, 24)
export const giftCardToken = (id: string) => `${id}.${sign(id)}`
export function cardIdFromToken(token: string | null | undefined): string | null {
  const [id, sig] = String(token ?? '').split('.')
  if (!id || !sig || !/^[0-9a-f-]{36}$/.test(id)) return null
  const want = Buffer.from(sign(id))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got) ? id : null
}

/** Where a card is sent: an email, or a Ghana mobile as +233… (null if neither) */
export function cardContact(typed: string): string | null {
  const n = normaliseAddress(String(typed ?? '').trim())
  if (!n) return null
  if (n.includes('@')) return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(n) && n.length <= 200 ? n : null
  const m = ghanaMobile(n)
  return m ? `+${m.replace(/^\+/, '')}` : null
}

// ---------------------------------------------------------------------------
// Buying (D170): pending until Paystack confirms; the code is made only then
// ---------------------------------------------------------------------------

export interface PurchaseInput { amountPesewas: number, recipientName: string, note?: string, fromName: string, sendTo: string }

export async function startGiftPurchase(input: PurchaseInput, opts: { callbackBase: string }) {
  const { settings } = await getCodeSettings()
  const g = settings.giftCards
  if (!g.selling) throw new BookingError(409, 'Gift cards aren\'t on sale right now.')
  if (!cardAmountOk(input.amountPesewas, g)) throw new BookingError(400, `Choose a whole amount from ${cedis(g.minPesewas)} to ${cedis(g.maxPesewas)}.`)
  const sendTo = cardContact(input.sendTo)
  if (!sendTo) throw new BookingError(400, 'Give an email or a Ghana mobile number for the card.')
  const config = useRuntimeConfig()
  const secretKey = String(config.paystackSecretKey || '')
  if (!secretKey) throw new BookingError(503, 'Paystack is not configured')
  const db = getAdminDB()
  // Cards bought for one address a day (the setting): only cards paid for count, so abandoned checkouts block no one
  const [{ n }] = (await db.execute(sql`select count(*)::int as n from gift_card where send_to = ${sendTo} and source = 'sale' and issued_at > now() - interval '1 day'`)).rows as [{ n: number }]
  if (n >= g.cardsPerBuyerPerDay) throw new BookingError(429, 'That\'s as many gift cards as one person can buy in a day. Try again tomorrow.')
  const terms = cardTerms(ghanaToday(), g)
  const [card] = await db.insert(giftCard).values({
    amountPesewas: input.amountPesewas,
    balancePesewas: 0,
    validUntil: terms.validUntil,
    refundUntil: terms.refundUntil,
    extendDays: terms.extendDays,
    hostIds: terms.hostIds,
    recipientName: input.recipientName.trim().slice(0, 60),
    note: input.note?.trim().slice(0, 300) || null,
    fromName: input.fromName.trim().slice(0, 60),
    sendTo
  }).returning()
  const reference = `GC-${card!.id.replace(/-/g, '').slice(-8).toUpperCase()}-1`
  const token = giftCardToken(card!.id)
  // Paystack needs an email and sends its receipt there: never the card's address, which may be the person it's a gift for
  const email = receiptEmail(null, String(config.public.appContactEmail || process.env.NUXT_APP_CONTACT_EMAIL || ''), reference.toLowerCase())
  if (!email) throw new BookingError(503, 'Checkout needs NUXT_APP_CONTACT_EMAIL')
  try {
    const res = await initializeCheckout({ amountPesewas: input.amountPesewas, email, reference, bookingCode: reference, callbackUrl: `${opts.callbackBase}/gift/${token}` }, secretKey)
    await db.update(giftCard).set({ purchaseReference: reference, authorizationUrl: res.authorizationUrl }).where(eq(giftCard.id, card!.id))
    await trace({ action: 'gift_card.checkout_started', subject: { type: 'gift_card', id: reference }, facts: { amountPesewas: input.amountPesewas } })
    return { reference, authorizationUrl: res.authorizationUrl, token }
  }
  catch (err) {
    await db.update(giftCard).set({ status: 'failed' }).where(eq(giftCard.id, card!.id))
    throw err
  }
}

/** A new code, unique (a clash, about one in a million million million, just tries again) */
async function freshCode(tx: Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]) {
  for (let i = 0; i < 5; i++) {
    const code = giftCardCode(randomBytes(12))
    const [taken] = await tx.select({ id: giftCard.id }).from(giftCard).where(eq(giftCard.code, code)).limit(1)
    if (!taken) return code
  }
  throw new Error('Could not make a unique gift card code')
}

/**
 * Paystack confirmed a card's purchase (the `payments.event` job, after
 * `verifyTransaction()`, D71): the card becomes active with its code and
 * balance. Never from the browser. A charge that doesn't match the card is
 * refused and raised for Josh (D83). Safe to run twice.
 */
export async function settleGiftPurchase(reference: string, verified: VerifyTransactionResult): Promise<string> {
  const db = getAdminDB()
  const [found] = await db.select({ id: giftCard.id }).from(giftCard).where(eq(giftCard.purchaseReference, reference)).limit(1)
  if (!found) return 'not ours'
  const out = await db.transaction(async (tx) => {
    const card = (await lockCard(tx, { id: found.id }))!
    if (card.status !== 'pending' && card.status !== 'failed') return { note: card.status === 'mismatch' ? 'already refused as a mismatch' : 'already applied', issued: false }
    if (verified.amount !== card.amountPesewas || verified.currency !== 'GHS') {
      await tx.update(giftCard).set({ status: 'mismatch', paystackTransactionId: verified.transactionId }).where(eq(giftCard.id, card.id))
      return { note: 'amount or currency differs from the card; not issued', issued: false, mismatch: true }
    }
    const code = await freshCode(tx)
    // VAT on a card at the sale or when it's spent is a setting (#549, D215); at the sale, the card's price is split here
    const t = (await getTaxSettings()).settings
    const taxBreakdownAtSale = t.giftCards.taxAt === 'sale' ? taxBreakdown([{ kind: t.giftCards.saleKind, amountPesewas: card.amountPesewas }], 0, t) : null
    await moveBalance(tx, card, { kind: 'issue', amountPesewas: card.amountPesewas, reason: 'bought', set: { code, codeLast4: code.slice(-4), status: 'active', issuedAt: new Date(), paystackTransactionId: verified.transactionId, taxBreakdown: taxBreakdownAtSale as unknown as Record<string, unknown> | null } })
    return { note: 'gift card issued', issued: true, id: card.id }
  })
  if ('mismatch' in out && out.mismatch) {
    await raiseAttention({ kind: 'payment_mismatch', key: `gift_mismatch:${reference}`, reference, amountPesewas: verified.amount, detail: `Paystack took ${verified.amount} pesewas ${verified.currency} for gift card ${reference}, which isn't what the card was for. No card was issued.` })
  }
  if (out.issued && 'id' in out && out.id) {
    await trace({ action: 'gift_card.issued', subject: { type: 'gift_card', id: reference }, facts: { amountPesewas: verified.amount } })
    await sendCard(out.id)
    await salesAlert()
  }
  return out.note
}

/** The card goes to where the buyer asked, through the outbox (D88); the text is never logged */
export async function sendCard(id: string) {
  const db = getAdminDB()
  const [card] = await db.select().from(giftCard).where(eq(giftCard.id, id)).limit(1)
  if (!card?.code || !card.sendTo) return
  const s = receiptSettings()
  const link = `${s.base}/gift/${giftCardToken(card.id)}`
  const who = card.recipientName ? ` for ${card.recipientName}` : ''
  let result: string
  if (card.sendTo.includes('@')) {
    if (s.missing.length) result = 'not_configured'
    else {
      const text = [
        `Your gift card${who} is ready: ${cedis(card.amountPesewas)}.`,
        '',
        `Code: ${card.code}`,
        `${card.validUntil >= NO_END ? 'It never runs out. Use it' : `Use it by ${ghanaDate(card.validUntil)}`} for any day or stay on ${s.brand.name}. Part of it can be kept for later; it can't be swapped for cash.`,
        '',
        `The card, to forward or print: ${link}`,
        '',
        'Keep the code safe: whoever has it can spend it.',
        '',
        `Sold by ${s.sellerName}.`
      ].join('\n')
      const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to: card.sendTo, subject: `Your gift card${who}: ${cedis(card.amountPesewas)}`, text }, { idempotencyKey: `gift-card-${card.id}` })
        .catch((err: Error) => ({ data: null, error: { name: 'thrown', message: err.message } }))
      result = res.error ? `failed: ${safeSubject(String(res.error.message)).slice(0, 80)}` : res.data?.id === 'outbox' ? 'held' : 'sent'
    }
  }
  else {
    const sms = await sendSms(card.sendTo, gsmText(`${brandLead(s.brand)}: your gift card${who}, ${ghs(card.amountPesewas)}. Code ${card.code}. ${card.validUntil >= NO_END ? 'No end date' : `Use by ${ghanaDate(card.validUntil)}`}. ${link}`), `Gift card ${card.purchaseReference ?? ''}`)
    result = sms.status === 'unclear' ? 'sent' : sms.status
  }
  await trace({ action: 'gift_card.sent', subject: { type: 'gift_card', id: card.id }, outcome: result === 'sent' || result === 'held' ? 'success' : 'failure', facts: { result } })
}

/** Josh is emailed once a day when the day's card sales pass the setting (D170) */
async function salesAlert() {
  const { settings } = await getCodeSettings()
  const limit = settings.giftCards.dailyAlertPesewas
  if (!limit) return
  const db = getAdminDB()
  const [{ total, cards }] = (await db.execute(sql`select coalesce(sum(amount_pesewas), 0)::int as total, count(*)::int as cards from gift_card where source = 'sale' and issued_at >= current_date`)).rows as [{ total: number, cards: number }]
  if (total < limit) return
  const day = ghanaToday()
  const s = receiptSettings()
  const to = attentionRecipients()
  const can = to.length > 0 && !s.missing.length
  // Kept first, once a day by its key: two sales at the same moment tell him once
  const first = await db.insert(activityAlert).values({ key: `gift_cards:${day}`, kind: 'gift_cards', day, count: cards, notifiedVia: can ? 'email' : 'none', notifiedAt: new Date() }).onConflictDoNothing({ target: activityAlert.key }).returning({ id: activityAlert.id })
  if (!first.length) return
  await trace({ action: 'gift_card.sales_alert', subject: { type: 'day', id: day }, facts: { totalPesewas: total, limitPesewas: limit } })
  if (!can) return
  const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to, subject: `Gift cards: ${cedis(total)} sold today`, text: `Gift card sales today have passed ${cedis(limit)} (the alert in System → Gift cards and codes → Settings): ${cedis(total)} so far.\n\n${s.base}/admin/82brands/system/gift-cards` }, { idempotencyKey: `gift-sales-${day}` })
    .catch((err: Error) => ({ error: err }))
  if (res.error) await db.update(activityAlert).set({ notifiedVia: 'none', notifyError: safeSubject(String(res.error.message)) }).where(eq(activityAlert.id, first[0]!.id))
}

/** The card's page for whoever has its link: no buyer contact, the code only once it's issued */
export async function giftCardView(token: string) {
  const id = cardIdFromToken(token)
  if (!id) return null
  const db = getAdminDB()
  const [card] = await db.select().from(giftCard).where(eq(giftCard.id, id)).limit(1)
  if (!card) return null
  const uses = await db.select({ kind: giftCardEntry.kind, amountPesewas: giftCardEntry.amountPesewas, bookingCode: giftCardEntry.bookingCode, at: giftCardEntry.createdAt })
    .from(giftCardEntry).where(and(eq(giftCardEntry.giftCardId, card.id), inArray(giftCardEntry.kind, ['spend', 'refund_back']))).orderBy(desc(giftCardEntry.createdAt)).limit(20)
  const today = ghanaToday()
  return {
    status: card.status === 'active' && card.validUntil < today ? 'expired' : card.status,
    code: card.status === 'active' || card.status === 'frozen' ? card.code : null,
    amountPesewas: card.amountPesewas,
    balancePesewas: card.balancePesewas,
    validUntil: card.validUntil,
    /** Taxed at the sale (#549, D215, a setting): the taxes in the card's price, as guests may see them */
    taxes: guestTaxes(card.taxBreakdown as TaxBreakdown | null, (await getTaxSettings()).settings.show),
    recipientName: card.recipientName,
    note: card.note,
    fromName: card.fromName,
    uses: uses.map(u => ({ kind: u.kind, amountPesewas: u.amountPesewas, bookingCode: u.bookingCode, at: u.at.toISOString() }))
  }
}

// ---------------------------------------------------------------------------
// Spending (D170): a payment, not a discount
// ---------------------------------------------------------------------------

/**
 * Pays what's due now on a booking from a gift card, under locks on the
 * booking and then the card: the smaller of the card's balance and what is
 * due. Writes a `gift_card` payment and moves the booking on exactly as a
 * Paystack charge does (`advanceAfterPayment()`). A card that covers only
 * part of a deposit leaves the booking waiting for the rest by Paystack.
 */
export async function payWithGiftCard(code: string, giftCode: string, opts: { payer: number }) {
  const db = getAdminDB()
  const result = await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
    if (!found) throw new BookingError(404, 'Booking not found')
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    const [{ now }] = (await tx.execute(sql`select now() as now`)).rows as [{ now: Date | string }]
    const dbNow = new Date(now).getTime()
    if (b!.status === 'awaiting_payment') {
      if (!b!.holdExpiresAt || b!.holdExpiresAt.getTime() <= dbNow) throw new BookingError(409, 'Your places were let go because the time to pay ran out. Book again to hold them.')
    }
    else if (b!.status === 'quoted') {
      if (!b!.quoteValidUntil || b!.quoteValidUntil < new Date(dbNow).toISOString().slice(0, 10)) throw new BookingError(409, `This quote ran out on ${b!.quoteValidUntil}. Ask for a new one.`)
      // A split quote's own deadline (#534, D221), as checkout
      if (b!.split && b!.holdExpiresAt && b!.holdExpiresAt.getTime() <= dbNow) throw new BookingError(409, 'The time to pay the shares ran out, so this quote has ended. Everyone who paid gets it back. Ask for a new one.')
    }
    else if (b!.status !== 'confirmed' && b!.status !== 'balance_due') throw new BookingError(409, 'There is nothing to pay on this booking.')
    // A booking on credit is paid against its invoice, by its link or bank transfer (#583, D254)
    if (b!.onCreditAt) throw new BookingError(409, 'This booking is on credit: it is paid against its invoice, not with a gift card.')
    const [payer] = await tx.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b!.id), eq(bookingPayer.number, opts.payer))).limit(1)
    if (!payer) throw new BookingError(404, 'Payer not found')
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, b!.id))
    // As checkout charges (#600): on a split booking, this payer's share due now
    const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b!.id))
    const charge = await chargeNow(tx, b!, payer, payments, refunds)
    if (!charge) throw new BookingError(409, 'There is nothing to pay on this booking.')

    const card = await lockCard(tx, { code: giftCode })
    const refusal = spendRefusal(card ? { status: card.status, balancePesewas: card.balancePesewas, validUntil: card.validUntil, hostIds: card.hostIds ?? null } : null, b!.organizationId, ghanaToday())
    if (refusal) throw new BookingError(refusal === 'not_found' ? 404 : 409, SPEND_MESSAGE[refusal])
    const amount = cardPays(card!.balancePesewas, charge.amountPesewas)
    const attempt = nextAttempt(payer.id, payments)
    const reference = `${paymentReference(b!.code, payer.number, attempt)}-GC`
    const [row] = await tx.insert(payment).values({
      organizationId: b!.organizationId,
      bookingId: b!.id,
      payerId: payer.id,
      purpose: charge.purpose,
      attempt,
      reference,
      amountPesewas: amount,
      status: 'success',
      method: 'gift_card',
      giftCardId: card!.id,
      channel: 'gift_card',
      paidAt: new Date()
    }).returning({ id: payment.id })
    const left = await moveBalance(tx, card!, { kind: 'spend', amountPesewas: -amount, bookingCode: b!.code, paymentId: row!.id, reason: charge.purpose })
    const advanced = await advanceAfterPayment(tx, b!)
    return { paymentId: row!.id, reference, amount, left, due: charge.amountPesewas, last4: card!.codeLast4, advanced }
  })
  await trace({ action: 'gift_card.spent', subject: { type: 'booking', id: code }, facts: { reference: result.reference, amountPesewas: result.amount, card: `****${result.last4}` } })
  let from = result.advanced.from
  for (const to of result.advanced.steps ?? []) {
    await trace({ action: `booking.${to}`, subject: { type: 'booking', id: code }, facts: { from, reference: result.reference } })
    from = to
  }
  const back = await refundIfOwed(result.paymentId)
  await queueReceipt('payment', result.paymentId)
  // The card may have been the payment that made the organiser's place free (#1100)
  await refundOrganiserPlace(result.paymentId)
  return {
    reference: result.reference,
    paidPesewas: result.amount,
    leftOnCardPesewas: result.left,
    stillDuePesewas: result.due - result.amount,
    note: back ? `${result.advanced.note}; refunded back onto the card (${back.reason})` : result.advanced.note
  }
}

/**
 * Bookings that ran out (expired) while a gift card had paid part of them:
 * what the card paid goes back onto it (D170). Every sweep looks at every
 * expired booking with a card payment not yet refunded, not only the ones it
 * just expired, so a stop or a failure is put right next time; a failure is
 * also raised for Josh. Called by the hold sweep.
 */
export async function returnCardPayments() {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select p.id, p.reference, b.code from payment p join booking b on b.id = p.booking_id
    where b.status = 'expired' and p.method = 'gift_card' and p.status = 'success'
      and not exists (select 1 from payment_refund r where r.payment_id = p.id and r.status <> 'failed')
    limit 200
  `)).rows as Array<{ id: string, reference: string, code: string }>
  for (const r of rows) {
    try {
      await refundPayment(r.id, { reason: 'late_payment' })
    }
    catch (err) {
      console.error(`[gift cards] Could not return a card payment: ${String((err as Error).message).slice(0, 120)}`)
      await raiseAttention({ kind: 'refund_not_started', key: `gift_return:${r.id}`, bookingCode: r.code, reference: r.reference, detail: 'A gift card paid part of a booking that ran out, and putting it back onto the card failed. The next sweep tries again.' })
    }
  }
  return rows.length
}

// ---------------------------------------------------------------------------
// Staff (sys-admins, two-step sign-in, D170)
// ---------------------------------------------------------------------------

/** Whether a card ever paid anything: once used, it never goes back to the buyer, even if refunds filled it again (D170) */
async function everUsed(tx: Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0], id: string) {
  const [row] = await tx.select({ id: giftCardEntry.id }).from(giftCardEntry).where(and(eq(giftCardEntry.giftCardId, id), eq(giftCardEntry.kind, 'spend'))).limit(1)
  return !!row
}

/** The card's latest try at sending its money back to the buyer */
async function lastBuyerRefund(tx: Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0], id: string) {
  const [row] = await tx.select({ id: giftCardEntry.id }).from(giftCardEntry).where(and(eq(giftCardEntry.giftCardId, id), eq(giftCardEntry.kind, 'buyer_refund'))).orderBy(desc(giftCardEntry.createdAt), desc(giftCardEntry.id)).limit(1)
  return row ?? null
}

/** The buyer's money back for a card not used at all, within its refund window: Paystack refunds the purchase */
export async function refundGiftCardToBuyer(id: string, opts: { userId: string, reason: string }) {
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  if (!secretKey) throw new BookingError(503, 'Paystack is not configured')
  const db = getAdminDB()
  const card = await db.transaction(async (tx) => {
    const c = await lockCard(tx, { id })
    if (!c) throw new BookingError(404, 'Gift card not found')
    if (!buyerRefundable({ status: c.status, source: c.source, amountPesewas: c.amountPesewas, balancePesewas: c.balancePesewas, refundUntil: c.refundUntil, used: await everUsed(tx, c.id) }, ghanaToday())) {
      throw new BookingError(409, 'Only a bought card not used at all can go back to the buyer, within its refund window.')
    }
    if (!c.paystackTransactionId) throw new BookingError(409, 'This card has no Paystack payment to refund.')
    await moveBalance(tx, c, { kind: 'buyer_refund', amountPesewas: -c.balancePesewas, reason: opts.reason, byUser: opts.userId, set: { status: 'refunding', buyerRefundPaystackId: null } })
    // An earlier try's Paystack id is gone, so late news of it can't settle this one. The entry is this try's own, so its id is the refund's reference at Paystack (#777, D341): a card refused once can be tried again
    return { ...c, refundReference: (await lastBuyerRefund(tx, c.id))!.id }
  })
  const sent = await sendBuyerRefund({ id, transactionId: card.paystackTransactionId!, amountPesewas: card.amountPesewas, last4: card.codeLast4!, purchaseReference: card.purchaseReference, entryId: card.refundReference }, opts)
  return { status: 'refunding', paystackRefundId: sent }
}

interface BuyerRefund { id: string, transactionId: number, amountPesewas: number, last4: string, purchaseReference: string | null, /** This try's ledger entry: the refund's reference at Paystack (D341) */ entryId: string }

/**
 * Asks Paystack for a buyer refund whose card is on hold, and closes a lost
 * answer by our own reference (`refundOnce()`, #778, D368). Paystack's no
 * puts the balance back; still no clear answer leaves the card on hold and
 * raises it. `askFirst`: a stop may have come after it was sent.
 */
async function sendBuyerRefund(c: BuyerRefund, opts: { userId?: string, reason: string, askFirst?: boolean }): Promise<number> {
  const db = getAdminDB()
  let res: RefundOutcome
  try {
    const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
    if (!secretKey) throw new RefundUnclear()
    res = await refundOnce({ transactionId: c.transactionId, amountPesewas: c.amountPesewas, full: true, reference: c.entryId }, secretKey, { askFirst: opts.askFirst })
  }
  catch (err) {
    if (!(err instanceof RefundUnclear)) {
      // Paystack said no: nothing went out, so the card is usable again with its balance
      await db.transaction(async (tx) => {
        const card = (await lockCard(tx, { id: c.id }))!
        // News of it may have settled it meanwhile
        if (card.status !== 'refunding' || (await lastBuyerRefund(tx, c.id))?.id !== c.entryId) throw new RefundUnclear({ cause: err })
        await moveBalance(tx, card, { kind: 'refund_back', amountPesewas: c.amountPesewas, reason: 'Paystack refused the buyer refund', byUser: opts.userId, set: { status: 'active' } })
      })
      throw err
    }
    // No clear answer (a timeout, Paystack down), nor when asked for it: the refund may have gone, so the card stays on hold, refunding, for a person to check
    await raiseAttention({ kind: 'refund_failed', key: `gift_refund_unclear:${c.entryId}`, reference: c.purchaseReference, amountPesewas: c.amountPesewas, detail: opts.askFirst
      ? `Gift card ****${c.last4} is on hold for a refund to its buyer, and Paystack's answer was never kept (the server may have restarted), so it may or may not have gone. The card stays on hold until Paystack says the money is back with the buyer.`
      : `Paystack gave no clear answer to the buyer refund of gift card ****${c.last4}. The card stays on hold (refunding): check Paystack before doing anything else.` })
    throw err
  }
  // Paystack took it: from here the card never becomes spendable again by this path
  await keepBuyerRefund(c, res)
  await trace({ action: 'gift_card.buyer_refund', userId: opts.userId, subject: { type: 'gift_card', id: c.id }, facts: { amountPesewas: c.amountPesewas, reason: opts.reason, paystackRefundId: res.id, ...(res.how === 'sent' ? {} : { how: res.how }) } })
  return res.id
}

/** Keeps Paystack's id on the card while this try is still its latest; one found already over is settled as its notice would */
async function keepBuyerRefund(c: BuyerRefund, res: { id: number, status: string, how?: string }) {
  // Paystack has it, so trouble on our side is never a refusal: the card stays on hold, and the sweep looks for the refund again
  try {
    await getAdminDB().update(giftCard).set({ buyerRefundPaystackId: res.id }).where(and(eq(giftCard.id, c.id), eq(giftCard.status, 'refunding')))
    if (res.how === 'found' && (res.status === 'processed' || res.status === 'failed')) await settleBuyerRefund({ paystackRefundId: res.id, ours: c.entryId, reference: c.purchaseReference, amountPesewas: c.amountPesewas }, res.status)
  }
  catch (err) {
    console.error(`[gift cards] Paystack has the buyer refund of ****${c.last4} and it couldn't be kept: ${String((err as Error)?.message ?? err).slice(0, 160)}`)
  }
}

/**
 * Paystack's answer on a buyer refund (from `settleRefund()`): refunded, or
 * back to active with its balance. Found by Paystack's id, by our own
 * reference (this try's ledger entry), or, for a notice with neither (#777,
 * D341), by the purchase and the card's whole amount while it is `refunding`.
 */
export async function settleBuyerRefund(notice: { paystackRefundId: number | null, ours: string | null, reference: string | null, amountPesewas: number | null }, status: 'processed' | 'failed'): Promise<string> {
  const db = getAdminDB()
  const one = async (where: SQL) => (await db.select({ id: giftCard.id }).from(giftCard).where(where).limit(1))[0]
  const byId = notice.paystackRefundId ? await one(eq(giftCard.buyerRefundPaystackId, notice.paystackRefundId)) : undefined
  const byRef = !byId && notice.ours ? (await db.select({ id: giftCardEntry.giftCardId }).from(giftCardEntry).where(and(eq(giftCardEntry.id, notice.ours), eq(giftCardEntry.kind, 'buyer_refund'))).limit(1))[0] : undefined
  const byPurchase = !byId && !byRef && notice.reference ? await one(and(eq(giftCard.purchaseReference, notice.reference), eq(giftCard.amountPesewas, notice.amountPesewas ?? -1), eq(giftCard.status, 'refunding'))!) : undefined
  const found = byId ?? byRef ?? byPurchase
  if (!found) return 'not ours'
  const out = await db.transaction(async (tx) => {
    const c = (await lockCard(tx, { id: found.id }))!
    // A repeat about an earlier try says nothing about this one
    if (c.status !== 'refunding' || (byRef && (await lastBuyerRefund(tx, c.id))?.id !== notice.ours)) return { note: 'already settled', last4: c.codeLast4 }
    // Failed, by the purchase alone: it could be an earlier try's news, or about one Paystack never answered (D318). The card stays on hold
    if (byPurchase && status === 'failed') {
      const tries = await tx.$count(giftCardEntry, and(eq(giftCardEntry.giftCardId, c.id), eq(giftCardEntry.kind, 'buyer_refund')))
      if (c.buyerRefundPaystackId == null || tries > 1) return { note: 'a buyer refund may have failed; raised', last4: c.codeLast4, unsure: (await lastBuyerRefund(tx, c.id))!.id }
    }
    if (status === 'processed') {
      await tx.update(giftCard).set({ status: 'refunded' }).where(eq(giftCard.id, c.id))
      return { note: 'gift card refunded to the buyer', last4: c.codeLast4 }
    }
    await moveBalance(tx, c, { kind: 'refund_back', amountPesewas: c.amountPesewas, reason: 'Paystack: buyer refund failed', set: { status: 'active' } })
    return { note: 'buyer refund failed; the card is active again', last4: c.codeLast4, failed: true }
  })
  if ('unsure' in out) {
    await raiseAttention({ kind: 'refund_failed', key: `gift_refund_unclear:${out.unsure}:failed`, reference: notice.reference, amountPesewas: notice.amountPesewas, detail: `Paystack says a buyer refund of gift card ****${out.last4} failed, but not which try. The card stays on hold (refunding): check Paystack before doing anything else.` })
    return out.note
  }
  await trace({ action: `gift_card.buyer_refund_${status}`, subject: { type: 'gift_card', id: found.id }, outcome: status === 'processed' ? 'success' : 'failure', facts: { paystackRefundId: notice.paystackRefundId } })
  if ('failed' in out) await raiseAttention({ kind: 'refund_failed', key: `gift_refund_failed:${notice.paystackRefundId ?? notice.ours ?? `${found.id}:${Date.now()}`}`, amountPesewas: null, detail: `Paystack says the buyer refund of gift card ****${out.last4} failed. The card is usable again; the buyer hasn't got their money back.` })
  return out.note
}

/** One a person already looks at is asked about once an hour */
const buyerAsked = new Map<string, number>()

/**
 * Cards on hold for a refund to their buyer that has no answer on record
 * after 10 minutes (#792, D343): the server stopped between putting the card
 * on hold and asking Paystack, or before its answer was saved, or Paystack
 * never answered. Asked for by our own reference (#778, D368), as a booking's
 * refund is: found, it goes on from there; clearly not there and nobody told
 * yet, it is sent; still unclear, it is raised once for each try. One already
 * raised is only looked for, never sent. Called by the payment sweep.
 */
export async function closeUnansweredBuyerRefunds(now = Date.now()): Promise<number> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select c.id, e.id as entry_id, c.code_last4, c.purchase_reference, c.amount_pesewas, c.paystack_transaction_id as transaction_id, e.reason,
      exists (select 1 from money_attention a where a.dedupe_key = 'gift_refund_unclear:' || e.id) as raised from gift_card c
    join lateral (select id, created_at, reason from gift_card_entry where gift_card_id = c.id and kind = 'buyer_refund' order by created_at desc, id desc limit 1) e on true
    where c.status = 'refunding' and c.buyer_refund_paystack_id is null and e.created_at < now() - interval '10 minutes'
      and (e.created_at > now() - interval '30 days' or not exists (select 1 from money_attention a where a.dedupe_key = 'gift_refund_unclear:' || e.id))
    order by raised, e.created_at limit 50
  `)).rows as Array<{ id: string, entry_id: string, code_last4: string, purchase_reference: string | null, amount_pesewas: number, transaction_id: string | number, reason: string | null, raised: boolean }>
  for (const [id, at] of buyerAsked) if (now - at >= 60 * 60_000) buyerAsked.delete(id)
  const todo = rows.filter(r => !r.raised || !buyerAsked.has(r.entry_id)).slice(0, 5)
  for (const r of todo) {
    const c: BuyerRefund = { id: r.id, transactionId: Number(r.transaction_id), amountPesewas: Number(r.amount_pesewas), last4: r.code_last4, purchaseReference: r.purchase_reference, entryId: r.entry_id }
    if (!r.raised) {
      // Read again just before it is sent: another server's sweep, or a person, may have got to it
      const [now] = (await db.execute(sql`select 1 as ok from gift_card c where c.id = ${c.id}::uuid and c.status = 'refunding' and c.buyer_refund_paystack_id is null and not exists (select 1 from money_attention a where a.dedupe_key = 'gift_refund_unclear:' || ${c.entryId}::text)`)).rows
      if (!now) continue
      // Raised, or its balance put back and raised, by itself
      await sendBuyerRefund(c, { reason: r.reason ?? 'buyer refund', askFirst: true }).catch(async (err: unknown) => {
        if (!(err instanceof RefundUnclear)) await raiseAttention({ kind: 'refund_failed', key: `gift_refund_failed:${c.entryId}`, reference: c.purchaseReference, amountPesewas: c.amountPesewas, detail: `The buyer refund of gift card ****${c.last4} hadn't gone, and Paystack refused it: ${String((err as Error).message).slice(0, 150)}. The card is usable again; the buyer hasn't got their money back.` })
      })
      continue
    }
    buyerAsked.set(r.entry_id, now)
    const there = await findRefund({ transactionId: c.transactionId, amountPesewas: c.amountPesewas, reference: c.entryId }, String(useRuntimeConfig().paystackSecretKey || '')).catch(() => null)
    if (!there) continue
    await keepBuyerRefund(c, { ...there, how: 'found' })
    await trace({ action: 'gift_card.buyer_refund_found', subject: { type: 'gift_card', id: c.id }, facts: { paystackRefundId: there.id } })
    await db.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(and(eq(moneyAttention.dedupeKey, `gift_refund_unclear:${c.entryId}`), eq(moneyAttention.status, 'open')))
  }
  return todo.length
}

/** Freeze or unfreeze a card: a reason, audited, an entry (D170) */
export async function setCardFrozen(id: string, frozen: boolean, opts: { userId: string, reason: string }) {
  const db = getAdminDB()
  await db.transaction(async (tx) => {
    const c = await lockCard(tx, { id })
    if (!c) throw new BookingError(404, 'Gift card not found')
    if (frozen ? c.status !== 'active' : c.status !== 'frozen') throw new BookingError(409, frozen ? 'Only an active card can be frozen.' : 'This card isn\'t frozen.')
    await tx.update(giftCard).set({ status: frozen ? 'frozen' : 'active', frozenAt: frozen ? new Date() : null, frozenReason: frozen ? opts.reason : null }).where(eq(giftCard.id, c.id))
    await tx.insert(giftCardEntry).values({ giftCardId: c.id, kind: frozen ? 'freeze' : 'unfreeze', amountPesewas: 0, balanceAfterPesewas: c.balancePesewas, reason: opts.reason, byUser: opts.userId })
  })
  await trace({ action: frozen ? 'gift_card.frozen' : 'gift_card.unfrozen', userId: opts.userId, subject: { type: 'gift_card', id }, facts: { reason: opts.reason } })
  return { status: frozen ? 'frozen' : 'active' }
}

/** The back office list: last four only, never the code or the buyer's contact */
export async function listGiftCards(limit = 200) {
  const db = getAdminDB()
  const today = ghanaToday()
  const cards = await db.select().from(giftCard).where(inArray(giftCard.status, ['active', 'frozen', 'refunding', 'refunded'])).orderBy(desc(giftCard.createdAt)).limit(limit)
  const used = new Set(cards.length ? (await db.selectDistinct({ id: giftCardEntry.giftCardId }).from(giftCardEntry).where(and(eq(giftCardEntry.kind, 'spend'), inArray(giftCardEntry.giftCardId, cards.map(c => c.id))))).map(r => r.id) : [])
  const [totals] = (await db.execute(sql`
    select
      coalesce(sum(amount_pesewas) filter (where source = 'sale' and issued_at >= date_trunc('month', now())), 0)::int as sold_month,
      count(*) filter (where source = 'sale' and issued_at >= date_trunc('month', now()))::int as cards_month,
      coalesce((select -sum(e.amount_pesewas) from gift_card_entry e where e.kind = 'spend' and e.created_at >= date_trunc('month', now())), 0)::int as spent_month,
      coalesce(sum(balance_pesewas) filter (where status in ('active', 'frozen') and valid_until >= current_date), 0)::int as held,
      count(*) filter (where status = 'active' and balance_pesewas > 0 and valid_until between current_date and current_date + 30)::int as ending_soon
    from gift_card where status in ('active', 'frozen', 'refunding', 'refunded')
  `)).rows as Array<{ sold_month: number, cards_month: number, spent_month: number, held: number, ending_soon: number }>
  return {
    totals: { soldMonthPesewas: totals!.sold_month, cardsMonth: totals!.cards_month, spentMonthPesewas: totals!.spent_month, heldPesewas: totals!.held, endingSoon: totals!.ending_soon },
    cards: cards.map(c => ({
      id: c.id,
      last4: c.codeLast4,
      source: c.source,
      status: c.status === 'active' && c.validUntil < today ? 'expired' : c.balancePesewas === 0 && c.status === 'active' ? 'spent' : c.status,
      amountPesewas: c.amountPesewas,
      balancePesewas: c.balancePesewas,
      issuedAt: c.issuedAt ? c.issuedAt.toISOString() : null,
      validUntil: c.validUntil,
      refundable: buyerRefundable({ status: c.status, source: c.source, amountPesewas: c.amountPesewas, balancePesewas: c.balancePesewas, refundUntil: c.refundUntil, used: used.has(c.id) }, today),
      frozenReason: c.frozenReason
    }))
  }
}
