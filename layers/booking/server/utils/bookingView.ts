import { ORGANISER_PLACE } from '../../../organisers/shared/utils/organiserReward'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { booking, bookingLine, giftCard, groupPlan, organization, payment, paymentRefund, receipt } from '~~/server/database/schema'
import { FIRST_PAYMENT } from '../../shared/utils/guestBooking'
import { bookingMoney, nextCharge, parseReference, paymentNet, towardTotal } from '../../shared/utils/payments'
import { getAdminDB } from '~~/server/utils/db-admin'
import { referralFor } from './referrals'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { guestTaxes, type TaxBreakdown } from '../../../catalogue/shared/utils/tax'
import { getCodeSettings } from './codeSettings'
import { issuedInvoiceNumber } from './corporate'
import { changesForBooking } from './weatherChanges'
import { bookingInStay } from './inStayOrders'
import { splitDueNow } from './splitPayment'
import { leftFor } from './owed'
import { changesGaveBack, changesUnsent, owedBackPesewas } from './changesOwedBack'
import { transfersPesewas } from './transfers'
import { guestRides } from '../../../tripdays/server/utils/rideCarRead'
import { liveStops } from './liveTrip'
import { organiserOfTrip } from '../../../organisers/server/utils/openTrips'

/** The rides of a booking that is going ahead, by the times its own plan has */
async function bookingRides(b: typeof booking.$inferSelect) {
  if (!['confirmed', 'balance_due', 'paid'].includes(b.status)) return []
  const now = new Date()
  const found = await guestRides(b, () => undefined, now)
  if (!found.length) return []
  const times = new Map((await liveStops({ id: b.id, onDate: String(b.onDate), nights: b.nights, organizationId: b.organizationId })).map(s => [s.lineId, { date: s.date, time: s.time }]))
  return guestRides(b, id => times.get(id), now)
}

/**
 * What the guest's booking page and the submit response show (#35). Amounts,
 * terms and status only: no contact details (the guest typed them), no net
 * rates, no partner contacts.
 */
export async function bookingView(id: string) {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(eq(booking.id, id)).limit(1)
  if (!b) return null
  const [host] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.id, b.organizationId)).limit(1)
  const [lines, payments, refunds, receipts] = await Promise.all([
    db.select().from(bookingLine).where(eq(bookingLine.bookingId, id)).orderBy(asc(bookingLine.sortOrder)),
    db.select().from(payment).where(eq(payment.bookingId, id)).orderBy(asc(payment.createdAt)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, id)),
    db.select({ kind: receipt.kind, subjectId: receipt.subjectId, channel: receipt.channel, status: receipt.status, sentAt: receipt.sentAt }).from(receipt).where(eq(receipt.bookingId, id)).orderBy(asc(receipt.createdAt))
  ])
  const money = bookingMoney(payments, refunds)
  // With something still to pay, an order that came off isn't counted while its refund waits: checkout doesn't either (#793, D366)
  if (!b.onCreditAt && (b.status === 'confirmed' || b.status === 'balance_due')) money.netPesewas = towardTotal(b, payments, refunds).netPesewas
  // A booking on credit: the bank transfers recorded on it count as paid (#583, D254)
  if (b.onCreditAt) {
    const t = await transfersPesewas(db, id)
    money.paidPesewas += t
    // Money on its way back is owed again at once, so Pay says what checkout charges (#844, D342)
    // …and so has what a cheaper weather change owes back, sent or not (#925)
    money.netPesewas += t - money.refundPendingPesewas - await changesUnsent(db, id)
  }
  // Paid in shares: what a cheaper weather change still owes back isn't the booking's, so it never hides what someone still owes (#642, D288)
  if (b.split) money.netPesewas -= await owedBackPesewas(db, id)
  const left = (await leftFor(db, b)).leftPesewas
  // Gift cards taxed at their sale (#568, D215): the part of the booking they paid already carried its taxes
  const cardIds = [...new Set(payments.map(p => p.giftCardId).filter((x): x is string => !!x))]
  const taxedCards = new Set(cardIds.length ? (await db.select({ id: giftCard.id }).from(giftCard).where(and(inArray(giftCard.id, cardIds), sql`${giftCard.taxBreakdown} is not null`))).map(c => c.id) : [])
  // A stop the host took off a request or quote stays on record, cancelled, while the booking goes on (#376, D144): not shown
  const ended = ['cancelled', 'refunded', 'expired'].includes(b.status)
  const shown = lines.filter(l => ended || l.status !== 'cancelled')
  // What guests may see of the taxes is a display setting, read now (D215)
  const taxShow = (await getTaxSettings()).settings.show
  return {
    code: b.code,
    status: b.status,
    /** Why it ended early, when it did: partner_declined | partner_timeout (#38), guest | full_refund (#323) */
    cancelReason: b.cancelReason,
    /** The host's address in the back office (/api/host/<slug>/…), for staff tools; not shown to guests */
    hostSlug: host?.slug ?? null,
    /** Quote path (#39): the last day this quote can be paid, and the host's note to the guest */
    quoteValidUntil: b.quoteValidUntil,
    quoteNote: b.quoteNote,
    /** False for a booking an agent made until the person agrees to the terms on the booking page; send acceptTerms with pay then (#119, D85) */
    termsAccepted: b.termsAcceptedAt != null,
    theme: b.themeSlug,
    /** Booked from a surprise plan (#134, D180): the booker's page says to keep it to themselves */
    surprise: b.groupPlanId ? await isSurprisePlan(b.groupPlanId) : false,
    /** The tour organiser whose trip this is (#992, D429), with their page's address while it is open; null otherwise */
    organisedBy: b.groupPlanId ? await organiserOfTrip(b.groupPlanId) : null,
    date: b.onDate,
    nights: b.nights,
    guests: b.guests,
    currency: b.currency,
    totalPesewas: b.totalPesewas,
    /** An offer code and what it took off (#275, D100); the lines add up to total + discount */
    promoCode: b.codeTerms?.kind === 'affiliate' || b.promoCode === ORGANISER_PLACE ? null : b.promoCode,
    discountPesewas: b.discountPesewas,
    /** The part of it that is the organiser's place (#1100, D493) */
    organiserRewardPesewas: b.organiserRewardPesewas,
    /** What we ask of a founding guest in return (#65, D315), as it was when they booked */
    foundingAsks: b.codeTerms?.kind === 'founding' ? String(b.codeTerms.asks ?? '') || null : null,
    /** The taxes in the total, as guests may see them (#549, D215): null when it carries none */
    taxes: guestTaxes(b.taxBreakdown as TaxBreakdown | null, taxShow),
    /** Where the guest came from: utm source, medium and campaign tags, never personal data (#275) */
    source: b.source,
    medium: b.medium,
    campaign: b.campaign,
    depositPesewas: b.depositPesewas,
    balancePesewas: b.balancePesewas,
    balanceDueDate: b.balanceDueDate,
    /** Pay before this, or the held places are let go */
    holdExpiresAt: b.status === 'awaiting_payment' ? b.holdExpiresAt : null,
    /** A quote the group split (#534, D221): the shares are due by the split's deadline, before the quote's last day */
    splitDueBy: b.status === 'quoted' && b.split ? b.holdExpiresAt : null,
    /** The launch terms it was made under (#659): what applies where neither a stop nor the policy has terms; null before they were kept */
    launchTerms: b.launchTerms ?? null,
    policy: b.policy ? { name: b.policy.name, depositPercent: b.policy.depositPercent, balanceDaysBefore: b.policy.balanceDaysBefore, refundTiers: b.policy.refundTiers, summary: b.policy.wording?.summary ?? null, cancellation: b.policy.wording?.cancellation ?? null } : null,
    lines: shown.map(l => ({
      product: l.productSlug,
      label: l.label,
      day: l.day,
      date: l.onDate,
      startTime: l.startTime || null,
      units: l.units,
      unitLabel: l.unitLabel,
      unitPricePesewas: l.unitPricePesewas,
      amountPesewas: l.amountPesewas,
      /** A stay's nights by rate, when they aren't all the weekday rate (#209) */
      nightRates: l.nightRates ?? null,
      bookingMode: l.bookingMode,
      status: l.status,
      /** Ordered in the flat (#66, D310): on the bill and under In your flat, not in the day */
      inStay: l.stayOrderId != null,
      /** The partner is asked to confirm this stop (#38) */
      asked: l.asked,
      /** When the partner must answer by; then the booking is refunded in full (D80) */
      partnerDueAt: l.partnerDueAt,
      /** partner | timeout, on a declined stop */
      declineReason: l.declineReason,
      /** This stop's own cancellation terms, copied at submit (D75, D84); null when the booking's policy applies */
      refundTiers: l.refundTiers ?? null,
      /** The latest forecast for an outdoor stop (#135, D181); null until checked */
      weather: l.weather ?? null,
      /** The guest kept the time after a warning */
      weatherKept: l.weatherKeptAt != null,
      /** A move asked for because of the weather: the departure, and yes | no once the partner answers */
      move: l.moveAskedAt ? { to: l.moveTo, askedAt: l.moveAskedAt, answer: l.moveAnswer } : null,
      /** An airport pick-up's flight, landing time, people, children's seats and big bags (#540, D262): the guest's and staff's; never in /api/v1 */
      arrival: l.arrival ?? null
    })),
    /**
     * Weather changes (#590, D261): the latest for each stop, with the stop it began on (a swapped stop is no longer
     * among the lines). What it does, where the answers stand, what to pay by when, and what goes back. No rates or ids of partners
     */
    weatherChanges: [...(await changesForBooking(b.id)).entries()].map(([lineId, c]) => {
      const l = lines.find(x => x.id === lineId)
      return { ...c, product: l?.productSlug ?? '', day: l?.day ?? 0, label: l?.label ?? '' }
    }),
    /** In-stay orders (#66, D310), and where the phone that booked can order: only while they are staying in a flat with a card */
    inStay: await bookingInStay(b),
    /** Paid, refunded and kept, summed over the booking's payments (#104) */
    ...money,
    // What reached them, with what was added to a small refund (#981, D390); what is left never counts it
    refundedPesewas: payments.reduce((n, p) => n + paymentNet(p, refunds).sentBack, 0),
    onItsWayPesewas: payments.reduce((n, p) => n + paymentNet(p, refunds).onItsWay, 0),
    ...(b.status === 'refunded' ? { netPesewas: 0 } : {}),
    /** What is left to pay, as checkout will ask for it (#918, D391): the one sum, for every screen and message. Null while it has no price */
    leftPesewas: left,
    /** Before its first payment, what checkout charges now: the deposit, or what is left of it (#918). Null when it isn't waiting for one */
    firstPaymentPesewas: !b.split && !b.onCreditAt && FIRST_PAYMENT.has(b.status) ? nextCharge(b, { id: '', number: 1, sharePesewas: null }, payments, refunds, await changesGaveBack(db, id))?.amountPesewas ?? 0 : null,
    onCredit: !!b.onCreditAt,
    /** A split booking (#101): what its booker, payer 1, owes now, as checkout will charge them (#600). Null when not split */
    splitDuePesewas: b.split ? await splitDueNow(db, b, 1, payments, refunds) : null,
    /** Receipts sent for this booking's payments and refunds (#41, D101): sent, held (the outbox, D88), no_address, not_configured or failed */
    receipts: receipts.map(r => ({ kind: r.kind, for: r.kind === 'payment' ? payments.find(p => p.id === r.subjectId)?.reference ?? null : payments.find(p => p.id === refunds.find(x => x.id === r.subjectId)?.paymentId)?.reference ?? null, channel: r.channel, status: r.status, sentAt: r.sentAt })),
    /** Each charge attempt with its own reference; no payer contact */
    payments: payments.map(p => ({
      reference: p.reference,
      purpose: p.purpose,
      amountPesewas: p.amountPesewas,
      status: p.status,
      /** Paid for an in-stay order, not the trip (#66) */
      inStay: p.stayOrderId != null,
      paidAt: p.paidAt,
      /** The booker's own attempt (payer 1), so the page waits only for theirs and names no other payer (#624) */
      byBooker: (parseReference(p.reference)?.payer ?? 1) === 1,
      refundedPesewas: paymentNet(p, refunds).sentBack,
      /** Paid from a gift card (#62, D170) */
      giftCard: p.method === 'gift_card',
      /** By a gift card taxed when it was bought (#568, D215): this part's taxes were on the card's sale */
      taxedAtSale: !!p.giftCardId && taxedCards.has(p.giftCardId)
    })),
    /** The guest's own referral code to share, once they've earned one (#62, D171): what a friend gets off, and what they get back */
    referral: await referralFor(b.id),
    /** The booking page offers "Pay with a gift card" while cards are sold or any card still holds money (#62, D170): a card stays spendable when sales stop */
    giftCards: (await getCodeSettings()).settings.giftCards.selling || ((await db.execute(sql`select exists (select 1 from gift_card where status = 'active' and balance_pesewas > 0) as any`)).rows[0] as { any: boolean }).any,
    /** A company's invoice in force (#63, D224): its number; the page offers the PDF with the same token. Null for everyone else */
    invoice: b.corporateAccountId ? await issuedInvoiceNumber(b.id) : null,
    /** Cancelled on credit (#632, D287): the charge the company owes, what's left of it and by when; null for everyone else */
    cancelCharge: b.status === 'cancelled' && b.cancelChargePesewas ? { chargePesewas: b.cancelChargePesewas, leftPesewas: left ?? 0, dueOn: b.creditDueOn } : null,
    /** Which car is coming (#1123, D533): each ride with a car chosen, and a smaller car's question. Plates and numbers only in D205's window */
    rides: await bookingRides(b),
    createdAt: b.createdAt
  }
}
export type BookingView = NonNullable<Awaited<ReturnType<typeof bookingView>>>

/** Whether the shared plan a booking came from is a surprise now (#134, D180) */
export async function isSurprisePlan(groupPlanId: string): Promise<boolean> {
  const [g] = await getAdminDB().select({ surprise: groupPlan.surprise }).from(groupPlan).where(eq(groupPlan.id, groupPlanId)).limit(1)
  return !!g?.surprise
}
