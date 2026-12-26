import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { guestTaxes, taxesPart, type TaxBreakdown } from '../../../catalogue/shared/utils/tax'
import { bookingTaxTerms } from './bookingTaxes'
import { and, eq, sql } from 'drizzle-orm'
import { booking, bookingPayer, corporateAccount, giftCard, payment, paymentRefund, receipt } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { notifyGuest, payerContact, type Ledger } from '~~/server/utils/notify'
import { gsmText } from '~~/server/utils/sms'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { bookingMoney, ownedAmounts } from '../../shared/utils/payments'
import { sentPesewas } from '../../shared/utils/refundRules'
import { receiptMessage, receiptSettings, receiptSms, type ReceiptInput } from '../../shared/utils/receipt'
import { transfersPesewas } from './transfers'
import { isWaitingPart } from './weatherChanges'
import { bookingToken, linkDay } from './bookingLink'
import { receiptWhatsApp } from '../../../messaging/shared/utils/guestMessages'
import { linkKeep } from './retentionPeriods'

export const RECEIPT_QUEUE = 'receipts.send'
export type ReceiptKind = 'payment' | 'refund'

/**
 * Queues a receipt (#41, D101) once a payment is verified with Paystack or a
 * refund is processed. Never throws: the money step has happened, and a
 * missed receipt must not undo or retry it. Without the job queue it sends
 * straight away.
 */
export async function queueReceipt(kind: ReceiptKind, id: string): Promise<void> {
  try {
    const boss = await usePgBoss()
    await boss.send(RECEIPT_QUEUE, { kind, id }, { singletonKey: `${kind}:${id}`, retryLimit: 5, retryDelay: 60, retryBackoff: true })
  }
  catch {
    await sendReceipt(kind, id).catch(err => console.error(`[receipts] ${kind} ${id}: ${(err as Error).message}`))
  }
}

/**
 * The receipt table as the dispatcher's ledger (#401, D148): one row per
 * receipt and channel. A channel is claimed atomically: a new row, or one
 * that failed, wasn't configured, or was left sending for 10 minutes (a
 * crash). Two jobs at once (a retried notice, two servers during a deploy)
 * can't both send on it.
 */
export function receiptLedger(organizationId: string, bookingId: string, kind: ReceiptKind, subjectId: string): Ledger {
  const db = getAdminDB()
  return {
    async claim(channel) {
      const [fresh] = await db.insert(receipt).values({ organizationId, bookingId, kind, subjectId, channel })
        .onConflictDoNothing({ target: [receipt.kind, receipt.subjectId, receipt.channel] }).returning({ id: receipt.id })
      if (fresh) return { claimed: true }
      const again = (await db.execute(sql`
        update receipt set status = 'sending', error = null, updated_at = now()
        where kind = ${kind} and subject_id = ${subjectId}::uuid and channel = ${channel}
          and (status in ('failed', 'not_configured') or (status = 'sending' and updated_at < now() - interval '10 minutes'))
        returning id`)).rows[0]
      if (again) return { claimed: true }
      const [now] = await db.select({ status: receipt.status }).from(receipt)
        .where(and(eq(receipt.kind, kind), eq(receipt.subjectId, subjectId), eq(receipt.channel, channel))).limit(1)
      return { claimed: false, status: now?.status ?? 'sending' }
    },
    async mark(channel, status, extra = {}) {
      await db.update(receipt).set({ status, ...extra })
        .where(and(eq(receipt.kind, kind), eq(receipt.subjectId, subjectId), eq(receipt.channel, channel)))
    }
  }
}

/**
 * Sends one receipt (#41, D101) to the payer who paid (the organiser is
 * payer 1; their email and phone are the booking's contact) through the
 * guest message dispatcher (#401, D148): WhatsApp to the phone while it is on
 * (#43), else SMS (D102), and the email as the copy. Each channel is recorded once in `receipt`: a repeat does nothing.
 * Logs carry the booking code, kind and outcome only.
 */
export async function sendReceipt(kind: ReceiptKind, id: string): Promise<string> {
  const db = getAdminDB()
  const refund = kind === 'refund' ? (await db.select().from(paymentRefund).where(eq(paymentRefund.id, id)).limit(1))[0] : null
  if (kind === 'refund' && refund?.status !== 'processed') return 'nothing to send: the refund isn\'t processed'
  const payId = kind === 'payment' ? id : refund!.paymentId
  const [pay] = await db.select().from(payment).where(eq(payment.id, payId)).limit(1)
  if (!pay || pay.status !== 'success') return 'nothing to send: the payment isn\'t verified'
  const [b] = await db.select().from(booking).where(eq(booking.id, pay.bookingId)).limit(1)
  const [payer] = await db.select().from(bookingPayer).where(eq(bookingPayer.id, pay.payerId)).limit(1)
  if (!b || !payer) return 'nothing to send: no booking'
  const s = receiptSettings()
  const msgBooking = { id: b.id, code: b.code, contactEmail: b.contactEmail, contactPhone: b.contactPhone }
  const { email, phone } = payerContact(msgBooking, payer)

  // SMS needs every setting but the sender email; email needs them all
  const smsMissing = s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
  const input = !smsMissing.length && (email || phone) ? await receiptInput(kind, b, pay, refund, s) : null
  const label = `${kind === 'payment' ? 'Receipt' : 'Refund'} for ${b.code}`

  const { summary } = await notifyGuest({
    kind: kind === 'payment' ? 'payment_receipt' : 'refund_receipt',
    subject: id,
    booking: msgBooking,
    payer: { isOrganiser: payer.isOrganiser, email: payer.email, phone: payer.phone },
    ledger: receiptLedger(b.organizationId, b.id, kind, id),
    content: {
      email: () => s.missing.length || !input
        ? { missing: s.missing }
        : { ...receiptMessage(input), from: `${s.brand.name} <${s.from}>`, idempotencyKey: `receipt-${kind}-${id}` },
      sms: () => smsMissing.length || !input
        ? { missing: smsMissing }
        : { text: gsmText(receiptSms(input)), label },
      whatsapp: () => smsMissing.length || !input ? null : receiptWhatsApp(input)
    }
  })
  return summary
}

/**
 * A team budget's booking (#103, D220): the company is the organiser's payer
 * row. Of the company's payments, the first ones up to the allowances count
 * as allowances; anything past them goes beyond, so its receipt says so.
 */
async function teamOf(b: typeof booking.$inferSelect, pay: typeof payment.$inferSelect, payments: Array<typeof payment.$inferSelect>, refunds: Array<typeof paymentRefund.$inferSelect>): Promise<ReceiptInput['team']> {
  const t = b.teamBudget
  // An order in the flat is the guest's own, whoever pays for the trip (#66)
  if (!t || pay.stayOrderId) return null
  const [payer] = await getAdminDB().select({ isOrganiser: bookingPayer.isOrganiser }).from(bookingPayer).where(eq(bookingPayer.id, pay.payerId)).limit(1)
  // A trip the host linked to a company record goes by the record's name as it is now (#614, D253)
  const [linked] = b.corporateAccountId ? await getAdminDB().select({ name: corporateAccount.name }).from(corporateAccount).where(eq(corporateAccount.id, b.corporateAccountId)).limit(1) : []
  const base = { company: linked?.name ?? t.company, people: t.people, allowancePesewas: t.allowancePesewas }
  if (!payer?.isOrganiser) return { ...base, payer: 'person' }
  // The company's payments before this one (by when they were paid, and never what was sent back as extra, #690) used up that much of the allowances
  const at = (p: typeof payment.$inferSelect) => (p.paidAt ?? p.createdAt).getTime()
  const before = ownedAmounts(payments, refunds).filter(p => p.payerId === pay.payerId && !p.stayOrderId && p.status === 'success' && p.id !== pay.id && at(p) <= at(pay)).reduce((n, p) => n + p.amountPesewas, 0)
  return { ...base, payer: 'company', allowancesInThisPesewas: t.allowancesPesewas == null ? pay.amountPesewas : t.allowancesPesewas - before }
}

/** What a receipt says: this payment or refund, and the booking's money after it */
async function receiptInput(
  kind: ReceiptKind,
  b: typeof booking.$inferSelect,
  pay: typeof payment.$inferSelect,
  refund: typeof paymentRefund.$inferSelect | null,
  s: ReturnType<typeof receiptSettings>
): Promise<ReceiptInput> {
  const db = getAdminDB()
  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, b.id)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
  ])
  const money = bookingMoney(payments, refunds)
  const card = pay.giftCardId ? (await db.select({ last4: giftCard.codeLast4, taxedAtSale: sql<boolean>`${giftCard.taxBreakdown} is not null` }).from(giftCard).where(eq(giftCard.id, pay.giftCardId)).limit(1))[0] ?? null : null
  const taxes = await receiptTaxes(b)
  // This payment is going straight back: the booking had ended, or it was more than the booking needed (D71)
  const back = kind === 'payment' ? refunds.find(r => r.paymentId === pay.id && r.status !== 'failed' && (r.reason === 'late_payment' || r.reason === 'overpaid')) ?? null : null
  const goingBack = back?.reason ?? null
  // Cancelled on credit (#632, D287): the charge is what is owed now, not the trip; bank transfers count as paid, as everywhere on credit (D254)
  const charged = !!b.onCreditAt && !!b.cancelChargePesewas
  const transfers = b.onCreditAt ? await transfersPesewas(db, b.id) : 0
  return {
    kind,
    brand: s.brand,
    sellerName: s.sellerName,
    link: `${s.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, linkDay(b), await linkKeep()))}`,
    code: b.code,
    tripDate: b.onDate,
    amountPesewas: kind === 'payment' ? pay.amountPesewas : sentPesewas(refund!),
    reference: pay.reference,
    at: kind === 'payment' ? (pay.paidAt ?? new Date()) : (refund!.updatedAt ?? new Date()),
    channel: pay.channel,
    // On credit, money on its way back is owed again, so a payment's receipt doesn't call it paid so far (#844, D342)
    paidPesewas: money.paidPesewas + transfers - (kind === 'payment' && b.onCreditAt ? money.refundPendingPesewas : 0),
    refundedPesewas: money.refundedPesewas,
    roundedUpPesewas: refunds.filter(r => r.status === 'processed').reduce((n, r) => n + r.roundedUpPesewas, 0),
    totalPesewas: charged ? b.cancelChargePesewas : b.totalPesewas,
    cancellationCharge: charged,
    balanceDueDate: b.balanceDueDate,
    goingBack: goingBack as 'late_payment' | 'overpaid' | null,
    inStayOrder: !!pay.stayOrderId,
    goingBackPesewas: back ? sentPesewas(back) : null,
    // Held, for a weather change, and not left for a person: a part waiting for the others' (#642, D288)
    waitingPart: kind === 'payment' && !!pay.weatherChangeId && !!pay.refundHeldAt && await isWaitingPart(db, pay.weatherChangeId, pay.id),
    team: kind === 'payment' ? await teamOf(b, pay, payments, refunds) : null,
    giftCardLast4: card?.last4 ?? null,
    ...taxes,
    // A refund's part of the booking's taxes (#568); none for a card taxed at its sale, whose taxes were on the card (D215)
    // Nor for money that was never part of the price: paid too late or twice, going straight back (D71)
    refundTaxes: kind === 'refund' && !card?.taxedAtSale && !['overpaid', 'late_payment'].includes(refund!.reason) ? taxesPart(taxes.taxes, refund!.amountPesewas, b.totalPesewas) : null,
    /** This payment was by a gift card taxed at its sale (#568, D225): its taxes were charged when the card was bought */
    cardTaxedAtSale: kind === 'payment' && !!card?.taxedAtSale
  }
}

/**
 * The taxes a receipt shows (#549, D215): every tax when receipts itemise
 * everything (the first value; a receipt is the tax record), else as the
 * booking page shows them; and the TIN while the booking's own terms have
 * VAT on.
 */
async function receiptTaxes(b: typeof booking.$inferSelect) {
  const { settings } = await getTaxSettings()
  const breakdown = b.taxBreakdown as TaxBreakdown | null
  const all = { ...settings.show, breakdown: true, lines: { vat: true, nhil: true, getfund: true, tourism: true }, kinds: Object.fromEntries(Object.keys(settings.show.kinds).map(k => [k, true])) as typeof settings.show.kinds }
  // The TIN the booking was sold under: its own terms, not today's settings (D215)
  const terms = bookingTaxTerms(b.taxTerms)
  return { taxes: guestTaxes(breakdown, settings.show.receiptsAll ? all : settings.show), vatNumber: terms.lines.vat.on && terms.vatNumber ? terms.vatNumber : null }
}
