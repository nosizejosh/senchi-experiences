import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, groupMember, payment, paymentRefund, product, weatherChange } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import type { PlannedDay } from '../../../catalogue/server/utils/planQuote'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { moneyOff, splitPayment } from '../../../catalogue/shared/utils/quote'
import { taxBreakdown, taxTotal } from '../../../catalogue/shared/utils/tax'
import { bookingTaxTerms, refreshBookingTaxes } from '../../../booking/server/utils/bookingTaxes'
import { changesOwedBack } from '../../../booking/server/utils/changesOwedBack'
import { getSplitSettings } from '../../../booking/server/utils/splitSettings'
import { neverOwned, ownedAmounts, tripMoney } from '../../../booking/shared/utils/payments'
import { effectiveShare, paidBy, splitDeadline } from '../../../booking/shared/utils/split'
import { accraDate, owedFor } from '../../../booking/shared/utils/payouts'
import { PAYSTACK_RULES } from '../../../booking/shared/utils/termsFeesRules'
import { ORGANISER_PLACE, ORGANISER_REWARD_RULES, paidOwnShare, payingOwnShare, rewardAfterChange, rewardPesewas, rewardTermsOf, type OrganiserRewardView, type RewardChange, type RewardLine, type RewardPayer, type RewardTerms } from '../../shared/utils/organiserReward'

/**
 * The organiser's reward on the server (#1100, D493). A one-way door (money,
 * D88): nothing a person sends turns it on, counts anyone or sets an amount.
 * It is worked out here alone: for what the plan's page says, for what a new
 * day or stop would do to it (`rewardAfter()`, which changes nothing), and in
 * `applyOrganiserReward()`, which `advanceAfterPayment()` calls under the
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
export async function rewardKept(o: { group: boolean, company: boolean }): Promise<{ organiser_reward?: Record<string, number> }> {
  const terms = o.group && !o.company ? await rewardNow() : null
  return terms ? { organiser_reward: { people: terms.people, percent: terms.percent, feeBp: terms.feeBp } } : {}
}

/** Whether the reward can be on this booking at all: a company pays for its people, and a founding guest's offer comes out of the host's own price (D315) */
const mayHave = (b: Pick<BookingRow, 'groupPlanId' | 'teamBudget' | 'corporateAccountId' | 'onCreditAt' | 'codeTerms'>) =>
  !!b.groupPlanId && !b.teamBudget && !b.corporateAccountId && !b.onCreditAt && b.codeTerms?.kind !== 'founding'

type LineRow = typeof bookingLine.$inferSelect
type NewLine = Pick<LineRow, 'amountPesewas' | 'units' | 'unitNetPesewas' | 'netPesewas' | 'supplierOrganizationId' | 'productId'>
/** What a change of day or of a stop would do to a booking's lines and price, as its own sums have it */
export interface TripChange {
  /** Lines that stay, by id, with what changes on them */
  lines?: Map<string, Partial<NewLine>>
  /** Lines it adds */
  added?: NewLine[]
  /** The line it takes out for the weather, and what of it goes back to the guest */
  swapped?: { lineId: string, refundPesewas: number }
  /** The trip's price after, without in-stay orders */
  totalPesewas: number
  /** Money given back by hand that comes off the price with it (#1062) */
  priceOffPesewas?: number
  /** How much more or less the organiser's own share is after */
  organiserChangePesewas?: number
}

/** A swapped stop is no longer paid whole: its partner keeps what their terms say, as their payout does, and a host what the guest wasn't given back (`hostStops()`) */
function kept(l: NewLine & Pick<LineRow, 'onDate' | 'partnerTerms'>, partner: boolean, swappedOn: string, refundPesewas: number): number | null {
  if (partner) return owedFor('late_cancel', { ...l, cancelledOn: swappedOn })?.amountPesewas ?? null
  return l.amountPesewas == null ? null : Math.max(0, l.amountPesewas - refundPesewas)
}

/** A booking's trip as the sums need it: its stops that stand, and any swapped out for the weather, whose partner may still keep something. With `change`, as it would be after */
async function tripOf(db: Db | Tx, b: BookingRow, change?: TripChange) {
  const rows = await db.select().from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), isNull(bookingLine.stayOrderId)))
  const swaps = rows.some(l => l.swappedAt) ? await db.select({ lineId: weatherChange.lineId, refundPesewas: weatherChange.refundPesewas }).from(weatherChange).where(and(eq(weatherChange.bookingId, b.id), eq(weatherChange.kind, 'swap'), eq(weatherChange.status, 'applied'))) : []
  const isPartner = (l: NewLine) => !!l.supplierOrganizationId && l.supplierOrganizationId !== b.organizationId
  const standing = rows.filter(l => !['cancelled', 'declined'].includes(l.status) && l.id !== change?.swapped?.lineId).map((l): NewLine => ({ ...l, ...change?.lines?.get(l.id) })).concat(change?.added ?? [])
  const gone = rows.filter(l => l.swappedAt || l.id === change?.swapped?.lineId).map((l): RewardLine => {
    const back = l.swappedAt ? swaps.find(s => s.lineId === l.id)?.refundPesewas ?? 0 : change!.swapped!.refundPesewas
    return { amountPesewas: l.amountPesewas, partner: isPartner(l), units: l.units, unitNetPesewas: l.unitNetPesewas, netPesewas: l.netPesewas, keptPesewas: kept(l, isPartner(l), accraDate(l.swappedAt ?? new Date()), back) }
  })
  const lines = [...standing.map((l): RewardLine => ({ amountPesewas: l.amountPesewas, partner: isPartner(l), units: l.units, unitNetPesewas: l.unitNetPesewas, netPesewas: l.netPesewas })), ...gone]
  const trip = tripMoney(await db.select().from(payment).where(eq(payment.bookingId, b.id)), await db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id)))
  // A goodwill: late, second and weather money was never the trip's or is off its price already, and so is what came off for a cheaper day
  const givenBackPesewas = trip.refunds.filter(r => r.status !== 'failed' && !neverOwned(r) && !r.weatherChangeId).reduce((n, r) => n + r.amountPesewas - (r.priceOffPesewas ?? 0), 0) - (change?.priceOffPesewas ?? 0)
  let taxesPesewas = taxTotal(b.taxBreakdown as Parameters<typeof taxTotal>[0])
  if (change) {
    // As `refreshBookingTaxes()` will have them once it is saved
    const ids = [...new Set(standing.map(l => l.productId).filter((id): id is string => !!id))]
    const kinds = new Map(ids.length ? (await db.select({ id: product.id, kind: product.kind }).from(product).where(inArray(product.id, ids))).map(p => [p.id, p.kind]) : [])
    taxesPesewas = taxTotal(taxBreakdown(standing.map(l => ({ kind: kinds.get(l.productId ?? '') ?? null, amountPesewas: l.amountPesewas })), b.discountPesewas, bookingTaxTerms(b.taxTerms)))
  }
  return { givenBackPesewas, lines, totalPesewas: change ? change.totalPesewas : b.totalPesewas == null ? null : b.totalPesewas - b.inStayPesewas, guests: b.guests, taxesPesewas }
}

/**
 * What a new day, or a stop changed for the weather, would do to the
 * organiser's reward (#1334): null when this booking has none, when the plan
 * can no longer come to it, or when it is as safe as it was. Reads only: a
 * person is told before they save it, and a guest isn't offered it.
 */
export async function rewardAfter(db: Db | Tx, b: BookingRow, change: TripChange): Promise<RewardChange | null> {
  const terms = rewardTermsOf(b.rules)
  if (!terms || !mayHave(b)) return null
  const given = !!b.organiserRewardPesewas
  let share: { before: number, after: number } | undefined
  if (!given) {
    if (!b.split || !TAKING.includes(b.status)) return null
    const payers = await payersOf(db, b.id)
    const now = payers.find(p => p.number === 1)?.sharePesewas
    if (!now || payingOwnShare(payers) < terms.people) return null
    share = { before: now, after: now + (change.organiserChangePesewas ?? 0) }
  }
  return rewardAfterChange({ given, terms, before: await tripOf(db, b), after: await tripOf(db, b, change), share })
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
 * `refundOrganiserPlace()`, after the transaction.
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
  const off = rewardPesewas(await tripOf(tx, b), terms, organiser.sharePesewas)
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

/** `booked`: the plan's booking that stands. What the plan's page says of the reward to someone in the plan (`rewardWords()`), or null when there is nothing to say. Never an amount: what fits is our margin */
export async function organiserRewardView(db: Db, o: { booked: BookingRow | null, day: PlannedDay | null, company: boolean, organisers: number, me: { id: string, role: string } }): Promise<OrganiserRewardView | null> {
  const { booked: b, day, me } = o
  if (b) {
    const terms = rewardTermsOf(b.rules)
    if (!terms || !mayHave(b)) return null
    const payers = await payersOf(db, b.id)
    const booker = payers.find(p => p.number === 1)
    const mine = !!booker?.groupMemberId && booker.groupMemberId === me.id
    const who = booker?.groupMemberId ? (await db.select({ firstName: groupMember.firstName }).from(groupMember).where(eq(groupMember.id, booker.groupMemberId)).limit(1))[0]?.firstName ?? null : null
    const say = (state: OrganiserRewardView['state'], paid = 0) => ({ state, people: terms.people, percent: terms.percent, paid, who, mine, several: false })
    if (b.organiserRewardPesewas) return say('given', terms.people)
    if (b.status === 'requested') return b.guests > terms.people ? say('priced') : null
    if (!TAKING.includes(b.status)) return null
    if (b.guests <= terms.people) return null
    const trip = await tripOf(db, b)
    const share = b.split ? booker?.sharePesewas ?? undefined : undefined
    if (!rewardPesewas(trip, terms, share)) return rewardPesewas({ ...trip, givenBackPesewas: 0 }, terms, share) ? say('gone') : terms.dayChanged ? say('moved') : null
    if (!b.split) {
      if (b.status !== 'awaiting_payment' && b.status !== 'quoted') return null
      // As `planSplit()` refuses it: someone has started paying, or too little time is left
      const started = await db.$count(payment, eq(payment.bookingId, b.id))
      return say(started || !splitDeadline(new Date(), b.onDate, await getSplitSettings(), b.status === 'quoted' ? b.quoteValidUntil : null) ? 'whole' : 'ahead')
    }
    return payingOwnShare(payers) < terms.people ? say('short') : say('counting', paidOwnShare(payers))
  }
  const terms = o.company || !day ? null : await rewardNow()
  if (!terms || !day || day.promo?.ok && day.promo.founding) return null
  // Too close to the day for a split: nobody could pay a share of their own
  if (!splitDeadline(new Date(), day.quote.date, await getSplitSettings())) return null
  const several = o.organisers > 1
  const say = (state: OrganiserRewardView['state']) => ({ state, people: terms.people, percent: terms.percent, paid: 0, who: null, mine: me.role === 'organiser' && !several, several })
  if (day.quote.guests <= terms.people) return say('small')
  if (day.hostPrices) return say('priced')
  const lines = day.quote.lines.map((l): RewardLine => {
    const p = day.products.get(l.product)
    return { amountPesewas: l.amountPesewas, partner: !!p && p.supplierOrganizationId !== p.organizationId, units: l.units, unitNetPesewas: p?.unitNetPesewas ?? null, netPesewas: p?.netPesewas ?? null }
  })
  const taxes = taxTotal(taxBreakdown(day.quote.lines.map(l => ({ kind: l.kind, amountPesewas: l.amountPesewas })), day.quote.discountPesewas, (await getTaxSettings()).settings))
  return rewardPesewas({ lines, totalPesewas: day.quote.totalPesewas, guests: day.quote.guests, taxesPesewas: taxes }, terms) ? say('ahead') : null
}
