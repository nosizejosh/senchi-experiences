import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, groupMember, payment, paymentRefund } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import type { PlannedDay } from '../../../catalogue/server/utils/planQuote'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { moneyOff, splitPayment } from '../../../catalogue/shared/utils/quote'
import { taxBreakdown, taxTotal } from '../../../catalogue/shared/utils/tax'
import { refreshBookingTaxes } from '../../../booking/server/utils/bookingTaxes'
import { changesOwedBack } from '../../../booking/server/utils/changesOwedBack'
import { getSplitSettings } from '../../../booking/server/utils/splitSettings'
import { ownedAmounts, tripMoney } from '../../../booking/shared/utils/payments'
import { effectiveShare, paidBy } from '../../../booking/shared/utils/split'
import { PAYSTACK_RULES } from '../../../booking/shared/utils/termsFeesRules'
import { ORGANISER_PLACE, ORGANISER_REWARD_RULES, paidOwnShare, payingOwnShare, rewardPesewas, rewardTermsOf, type OrganiserRewardView, type RewardLine, type RewardPayer, type RewardTerms } from '../../shared/utils/organiserReward'

/**
 * The organiser's reward on the server (#1100, D493). A one-way door (money,
 * D88): nothing a person sends turns it on, counts anyone or sets an amount.
 * It is worked out in two places alone: here for what the plan's page says,
 * and `applyOrganiserReward()`, which `advanceAfterPayment()` calls under the
 * booking's lock each time a payment is confirmed.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type BookingRow = typeof booking.$inferSelect

/** The reward as it is set now, for a plan being booked; null while it is off */
async function rewardNow(): Promise<RewardTerms | null> {
  const r = await rulesNow(ORGANISER_REWARD_RULES)
  return r.reward === 'on' ? { people: r.people, percent: r.percent, feeBp: (await rulesNow(PAYSTACK_RULES)).feeBp } : null
}

/** What a booking made from a shared plan keeps in `rules`, so a later change never reaches it (D267); nothing for a company's booking or while it is off */
export async function rewardKept(o: { group: boolean, company: boolean }): Promise<{ organiser_reward?: RewardTerms & Record<string, number> }> {
  const terms = o.group && !o.company ? await rewardNow() : null
  return terms ? { organiser_reward: { ...terms } } : {}
}

/** Whether the reward can be on this booking at all: a company pays for its people, and a founding guest's offer comes out of the host's own price (D315) */
const mayHave = (b: Pick<BookingRow, 'groupPlanId' | 'teamBudget' | 'corporateAccountId' | 'onCreditAt' | 'codeTerms'>) =>
  !!b.groupPlanId && !b.teamBudget && !b.corporateAccountId && !b.onCreditAt && b.codeTerms?.kind !== 'founding'

/** A booking's trip as the sums need it: its stops that stand, and any swapped out for the weather, whose partner may still keep something */
async function tripOf(db: Db | Tx, b: BookingRow) {
  const rows = await db.select().from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), isNull(bookingLine.stayOrderId)))
  const lines: RewardLine[] = rows.filter(l => !['cancelled', 'declined'].includes(l.status) || l.swappedAt).map(l => ({ amountPesewas: l.amountPesewas, partner: !!l.supplierOrganizationId && l.supplierOrganizationId !== b.organizationId, units: l.units, unitNetPesewas: l.unitNetPesewas, netPesewas: l.netPesewas }))
  return { lines, totalPesewas: b.totalPesewas == null ? null : b.totalPesewas - b.inStayPesewas, guests: b.guests, taxesPesewas: taxTotal(b.taxBreakdown as Parameters<typeof taxTotal>[0]) }
}

/** The payers with what each has paid towards their share, as checkout counts it */
async function payersOf(db: Db | Tx, bookingId: string) {
  const [payers, payments, refunds] = await Promise.all([
    db.select().from(bookingPayer).where(eq(bookingPayer.bookingId, bookingId)).orderBy(asc(bookingPayer.number)),
    db.select().from(payment).where(eq(payment.bookingId, bookingId)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId))
  ])
  const trip = tripMoney(payments, refunds)
  const counted = ownedAmounts(trip.payments, [...trip.refunds, ...await changesOwedBack(db, bookingId)])
  return payers.map((p): RewardPayer & { id: string, groupMemberId: string | null } => ({ id: p.id, groupMemberId: p.groupMemberId, number: p.number, status: p.status, sharePesewas: effectiveShare(p), paidPesewas: paidBy(counted, p.id) }))
}

/** States in which a split booking still takes shares: until it is paid, or over */
const TAKING = ['awaiting_payment', 'quoted', 'awaiting_partner', 'confirmed', 'balance_due']

/**
 * Takes the organiser's place off a booking once enough people have paid, and
 * returns the booking as it then is. Inside the caller's transaction, which
 * holds the booking's lock and has just counted a payment. Once a booking:
 * `organiser_reward_pesewas` is set with the total, so a notice that comes
 * twice changes nothing. What the organiser had paid of it goes back by
 * `organiserPayments()`, after the transaction.
 */
export async function applyOrganiserReward(tx: Tx, b: BookingRow): Promise<BookingRow> {
  const terms = rewardTermsOf(b.rules)
  if (!terms || !b.split || b.organiserRewardPesewas || !mayHave(b) || !TAKING.includes(b.status) || b.totalPesewas == null) return b
  // Past its deadline the split has ended, even before the minute's sweep says so (D178)
  if (b.status === 'awaiting_payment' || b.status === 'quoted') {
    const [open] = (await tx.execute(sql`select 1 from booking where id = ${b.id}::uuid and hold_expires_at > now()`)).rows
    if (!open) return b
  }
  const payers = await payersOf(tx, b.id)
  const organiser = payers.find(p => p.number === 1)
  if (!organiser?.sharePesewas || paidOwnShare(payers) < terms.people) return b
  const off = rewardPesewas(await tripOf(tx, b), terms, { pesewas: organiser.sharePesewas, smallestPesewas: (await getSplitSettings()).minSharePesewas })
  if (!off) return b

  // The quote engine takes it off, as it does a code (D39); in-stay orders are paid by themselves
  const priced = b.totalPesewas - b.inStayPesewas + b.discountPesewas
  const after = moneyOff(priced, { code: b.discountPesewas, organiser_reward: off })
  // Before it confirms, the deposit follows the new total by the same terms; after, it is in already and only the rest falls
  const collecting = b.status === 'awaiting_payment' || b.status === 'quoted'
  const pay = collecting
    ? splitPayment(after.totalPesewas, { date: b.onDate, depositPercent: b.policy?.depositPercent ?? 100, balanceDaysBefore: b.policy?.balanceDaysBefore ?? null })
    : { depositPesewas: Math.min(b.depositPesewas ?? 0, after.totalPesewas), balancePesewas: after.totalPesewas - Math.min(b.depositPesewas ?? 0, after.totalPesewas), balanceDueDate: b.balanceDueDate }
  const [now] = await tx.update(booking).set({
    totalPesewas: after.totalPesewas + b.inStayPesewas,
    discountPesewas: after.discountPesewas,
    organiserRewardPesewas: after.off.organiser_reward,
    promoCode: b.promoCode ?? ORGANISER_PLACE,
    ...pay
  }).where(eq(booking.id, b.id)).returning()
  const left = organiser.sharePesewas - off
  await tx.update(bookingPayer).set({ sharePesewas: left > 0 ? left : null }).where(eq(bookingPayer.id, organiser.id))
  const taxes = await refreshBookingTaxes(tx, b.id)
  await trace({ action: 'booking.organiser_reward', subject: { type: 'booking', id: b.code }, facts: { rewardPesewas: off, people: terms.people, percent: terms.percent, totalPesewas: now!.totalPesewas } }, tx)
  return { ...now!, taxBreakdown: taxes as unknown as Record<string, unknown> }
}

/** The organiser's own payments on a rewarded booking, for `refundIfOwed()` to send back what is over their share. Asked again on every retry of a notice, so one that stopped half way still finishes */
export async function organiserPayments(db: Db, bookingId: string): Promise<string[]> {
  const rows = await db.select({ id: payment.id }).from(payment)
    .innerJoin(booking, eq(booking.id, payment.bookingId)).innerJoin(bookingPayer, eq(bookingPayer.id, payment.payerId))
    .where(and(eq(payment.bookingId, bookingId), eq(payment.status, 'success'), isNull(payment.stayOrderId), isNull(payment.weatherChangeId), eq(bookingPayer.number, 1), sql`${booking.organiserRewardPesewas} > 0`))
    .orderBy(sql`${payment.paidAt} desc`)
  return rows.map(r => r.id)
}

/** What the plan's page says of the reward to someone in the plan (`rewardWords()`), or null when there is nothing to say. Never an amount: what fits is our margin */
export async function organiserRewardView(db: Db, o: { booked: BookingRow | null, day: PlannedDay | null, company: boolean, me: { id: string, role: string } }): Promise<OrganiserRewardView | null> {
  const { booked: b, day, me } = o
  if (b && !['cancelled', 'refunded', 'expired'].includes(b.status)) {
    const terms = rewardTermsOf(b.rules)
    if (!terms || !mayHave(b)) return null
    const payers = await payersOf(db, b.id)
    const booker = payers.find(p => p.number === 1)
    const mine = !!booker?.groupMemberId && booker.groupMemberId === me.id
    const who = booker?.groupMemberId ? (await db.select({ firstName: groupMember.firstName }).from(groupMember).where(eq(groupMember.id, booker.groupMemberId)).limit(1))[0]?.firstName ?? null : null
    const say = (state: OrganiserRewardView['state'], paid = 0) => ({ state, people: terms.people, percent: terms.percent, paid, who, mine })
    if (b.organiserRewardPesewas) return say('given', terms.people)
    if (b.status === 'requested') return b.guests > terms.people ? say('priced') : null
    if (!TAKING.includes(b.status)) return null
    if (b.guests <= terms.people) return null
    if (!rewardPesewas(await tripOf(db, b), terms, b.split && booker?.sharePesewas ? { pesewas: booker.sharePesewas, smallestPesewas: (await getSplitSettings()).minSharePesewas } : undefined)) return null
    if (!b.split) return b.status === 'awaiting_payment' || b.status === 'quoted' ? say('ahead') : null
    return payingOwnShare(payers) < terms.people ? say('short') : say('counting', paidOwnShare(payers))
  }
  const terms = o.company || !day ? null : await rewardNow()
  if (!terms || !day || day.promo?.ok && day.promo.founding) return null
  const say = (state: OrganiserRewardView['state']) => ({ state, people: terms.people, percent: terms.percent, paid: 0, who: null, mine: me.role === 'organiser' })
  if (day.quote.guests <= terms.people) return say('small')
  if (day.hostPrices) return say('priced')
  const lines = day.quote.lines.map((l): RewardLine => {
    const p = day.products.get(l.product)
    return { amountPesewas: l.amountPesewas, partner: !!p && p.supplierOrganizationId !== p.organizationId, units: l.units, unitNetPesewas: p?.unitNetPesewas ?? null, netPesewas: p?.netPesewas ?? null }
  })
  const taxes = taxTotal(taxBreakdown(day.quote.lines.map(l => ({ kind: l.kind, amountPesewas: l.amountPesewas })), day.quote.discountPesewas, (await getTaxSettings()).settings))
  return rewardPesewas({ lines, totalPesewas: day.quote.totalPesewas, guests: day.quote.guests, taxesPesewas: taxes }, terms) ? say('ahead') : null
}
