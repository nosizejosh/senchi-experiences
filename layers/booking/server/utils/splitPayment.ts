import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, corporateAccount, groupMember, groupPlan, groupTraveller, invoice, payment, paymentRefund } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { neverOwned, paymentNet, tripTotal, tripMoney } from '../../shared/utils/payments'
import { sentPesewas } from '../../shared/utils/refundRules'
import { allowanceOf, allowanceShares, choicesShares, coverShare, customShares, dropShare, equalShares, paysWhenSplit, splitDeadline, splitDue, splitProgress, type PayerChange, type SplitAsk, type SplitMethod, type SplitPays } from '../../shared/utils/split'
import { getSplitSettings } from './splitSettings'
import { BookingError } from './submitBooking'
import { RefundUnclear } from '../../../payments/server/utils/paystack'
import { prepareRefund, sendRefund, type PreparedRefund } from './refundPayment'
import { raiseAttention } from './attention'
import { changesOwedBack } from './changesOwedBack'
import { groupChanges } from './weatherChanges'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { guestTaxes, sharesIncluded, type TaxBreakdown } from '../../../catalogue/shared/utils/tax'
import { taxesIncluded } from '../../../catalogue/shared/utils/taxIncluded'

/**
 * Split payment (#101, D177, D178, D179): a booking made from a shared plan
 * is paid by each person's own share, through their own Paystack checkout
 * (`<code>-P<n>-<attempt>`). Every share is worked out here, on the server,
 * from the booking's own total and lines; nothing a browser sends sets an
 * amount. Shares always add up to the total. The places stay held until the
 * split's deadline; the booking confirms only when the last share is in
 * (`outcomeOfCharge()`), and if the deadline passes first, its places go and
 * everyone who paid is refunded in full (`refundEndedSplits()`).
 *
 * Payers' names and numbers come from the group's members, are stored on
 * `booking_payer` like the organiser's are on `booking`, and are never logged
 * or written to the audit log.
 */

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

const ENDED = ['cancelled', 'refunded', 'expired', 'completed']

/** How this booking's split is paid (#548, D192): from its policy as booked; all at once when it doesn't say. Once it is confirmed, whatever is left is the rest of each share, by the balance date: a split paid all at once has some left only after a move to a dearer day (#965, D393) */
export const splitPaysOf = (b: { policy: unknown, status?: string }): SplitPays => b.status === 'confirmed' || b.status === 'balance_due' || (b.policy as { splitPays?: string } | null)?.splitPays === 'deposit' ? 'deposit' : 'full'

/**
 * What payer `number` of a split booking owes now (#548, D192): their deposit
 * part while the deposit is collected, else what's left of their share, never
 * under the smallest share. Checkout charges this, and the booking page's Pay
 * shows it to the booker, payer 1 (#600), so the two can't differ. 0 when they
 * owe nothing now (paid, covered, dropped out, or not a payer).
 */
export async function splitDueNow(db: Db | Tx, b: Parameters<typeof splitDue>[0] & { id: string, policy: unknown }, number: number, payments: Parameters<typeof splitDue>[3], refunds: Parameters<typeof splitDue>[4]) {
  const payers = await db.select().from(bookingPayer).where(eq(bookingPayer.bookingId, b.id))
  // What someone ordered in their flat is theirs, never part of a share (#66, #965)
  const trip = tripMoney(payments, refunds)
  return splitDue(b, splitPaysOf(b), payers, trip.payments, [...trip.refunds, ...await changesOwedBack(db, b.id)], (await getSplitSettings()).minSharePesewas).rows.find(r => r.number === number)?.nowPesewas ?? 0
}

/** The group's booking still in play, newest first: one that ended doesn't stop the group booking again */
export async function groupBooking(db: Db | Tx, groupId: string) {
  const rows = await db.select().from(booking).where(eq(booking.groupPlanId, groupId)).orderBy(sql`${booking.createdAt} desc`).limit(5)
  return rows.find(b => !ENDED.includes(b.status)) ?? rows[0] ?? null
}

async function lockBooking(tx: Tx, groupId: string) {
  const b = await groupBooking(tx, groupId)
  if (!b) throw new BookingError(404, 'The group hasn\'t booked yet.')
  await tx.execute(sql`select id from booking where id = ${b.id}::uuid for update`)
  // Payments too, in the same order as everywhere else (booking first), so a share being applied waits
  await tx.execute(sql`select id from payment where booking_id = ${b.id}::uuid order by id for update`)
  const [fresh] = await tx.select().from(booking).where(eq(booking.id, b.id)).limit(1)
  const [{ now }] = (await tx.execute(sql`select now() as now`)).rows as Array<{ now: Date | string }>
  return { b: fresh!, now: new Date(now) }
}

export interface SplitRequest {
  /** start: the shares the organiser saw in the preview, payer 1 first; anything else since (the list, a choice) is 409 */
  expect?: number[]
  /** `allowance`: the plan's team budget (#103, D219); the payers are then everyone on the list over it, and `members` is ignored */
  method: SplitAsk
  /** The other members who pay a share (group_member ids); the organiser who booked is always payer 1 */
  members: string[]
  /** Custom only: pesewas per payer, the organiser first, then `members` in order */
  amounts?: number[]
}

/**
 * Works out the shares for a split, without saving anything (preview) or
 * saving them (start). Only a booking awaiting payment, inside its hold,
 * with nothing paid or started yet, not split already. The other payers must
 * be members of the group who are on its list of who's coming (D176) and
 * left their number. By choices: each person's part goes to whoever pays for
 * them (themselves if they pay, else whoever put them on the list if they
 * pay, else the organiser), and places nobody named go to the organiser.
 */
export async function planSplit(tx: Tx, groupId: string, req: SplitRequest, b: typeof booking.$inferSelect, now: Date) {
  // A day the host prices splits once the quote is sent (#534, D221): until its last day, or the usual deadline if sooner
  if (b.status === 'requested') throw new BookingError(409, 'The host is pricing this day. Once the quote comes, you can split it.')
  if (b.status !== 'awaiting_payment' && b.status !== 'quoted') throw new BookingError(409, 'This booking can\'t be split now.')
  if (b.status === 'awaiting_payment' && (!b.holdExpiresAt || b.holdExpiresAt.getTime() <= now.getTime())) throw new BookingError(409, 'The places were let go because the time to pay ran out. Book again.')
  if (b.status === 'quoted' && (!b.quoteValidUntil || b.quoteValidUntil < now.toISOString().slice(0, 10))) throw new BookingError(409, 'The quote ran out. Ask the host for a new one.')
  if (b.split) throw new BookingError(409, 'The booking is split already.')
  const started = await tx.$count(payment, eq(payment.bookingId, b.id))
  if (started) throw new BookingError(409, 'Someone has started paying, so this booking is paid in one go. Split payment is chosen before anyone pays.')
  if (b.totalPesewas == null) throw new BookingError(409, 'The booking has no total yet.')
  // An invoice in force bills the whole trip to the company (D224): splitting now would bill the team's shares twice (#614, D253)
  const [billed] = await tx.select({ number: invoice.number, company: corporateAccount.name }).from(invoice).innerJoin(corporateAccount, eq(corporateAccount.id, invoice.accountId)).where(and(eq(invoice.bookingId, b.id), eq(invoice.status, 'issued'))).limit(1)
  if (billed) throw new BookingError(409, `The host has invoiced ${billed.company} for the whole trip (${billed.number}). Ask them to void that invoice, then split it; they can then invoice the company's share.`)
  // The numbers System → Groups and split payment sets (#548, D191)
  const settings = await getSplitSettings()
  const deadline = splitDeadline(now, b.onDate, settings, b.status === 'quoted' ? b.quoteValidUntil : null)
  if (!deadline) throw new BookingError(409, b.status === 'quoted' ? 'Too little time is left on the quote or before the trip to split it: pay it in one go.' : 'The trip is too close to split the payment: pay it in one go.')

  const [organiser] = await tx.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b.id), eq(bookingPayer.number, 1))).limit(1)
  const roster = await tx.select().from(groupTraveller).where(and(eq(groupTraveller.groupId, groupId), sql`${groupTraveller.removedAt} is null`)).orderBy(asc(groupTraveller.createdAt), asc(groupTraveller.id))
  if (req.method === 'allowance') return planAllowance(tx, groupId, b, organiser!, roster, deadline, settings.minSharePesewas)
  const ids = [...new Set(req.members)]
  if (ids.length !== req.members.length || (organiser?.groupMemberId && ids.includes(organiser.groupMemberId))) throw new BookingError(400, 'Choose each person once, and not the organiser who booked.')
  if (!ids.length) throw new BookingError(400, 'Choose at least one other person to split with.')
  if (ids.length > 199) throw new BookingError(400, 'At most 200 people can share a booking.')
  const members = ids.length ? await tx.select().from(groupMember).where(and(eq(groupMember.groupId, groupId), inArray(groupMember.id, ids), sql`${groupMember.leftAt} is null`)) : []
  const onList = new Set(roster.map(r => r.memberId).filter(Boolean))
  if (members.length !== ids.length || members.some(m => !m.phone || !onList.has(m.id))) throw new BookingError(400, 'Each person who pays a share must be in the plan and on its list of who\'s coming.')
  const ordered = ids.map(id => members.find(m => m.id === id)!)
  const n = ordered.length + 1

  let shares
  if (req.method === 'equal') shares = equalShares(b.totalPesewas, n, settings.minSharePesewas)
  else if (req.method === 'custom') {
    if (req.amounts?.length !== n) return { error: 'Give a share for each person.' } as const
    shares = customShares(b.totalPesewas, req.amounts, settings.minSharePesewas)
  }
  else {
    const lines = await tx.select({ product: bookingLine.productSlug, amountPesewas: bookingLine.amountPesewas, priceBasis: bookingLine.priceBasis }).from(bookingLine).where(eq(bookingLine.bookingId, b.id))
    const [g] = await tx.select({ plan: groupPlan.plan }).from(groupPlan).where(eq(groupPlan.id, groupId)).limit(1)
    // Whoever pays for each person on the list: themselves, else whoever put them on, else the organiser
    const index = new Map<string, number>(ordered.map((m, i) => [m.id, i + 1]))
    if (organiser?.groupMemberId) index.set(organiser.groupMemberId, 0)
    const people = roster.map(r => ({ id: r.id, skips: r.skips, payer: index.get(r.memberId ?? '') ?? index.get(r.addedBy ?? '') ?? 0 }))
    shares = choicesShares(b.totalPesewas, lines.map(l => ({ product: l.product ?? '', amountPesewas: l.amountPesewas })), people, b.guests, new Set(lines.filter(l => l.priceBasis === 'night').map(l => l.product ?? '')), n, g?.plan.stops ?? [], settings.minSharePesewas)
  }
  if ('error' in shares) return { error: shares.error } as const
  return {
    deadline,
    pays: paysWhenSplit(splitPaysOf(b), b, deadline),
    teamBudget: null as null | { company: string, allowancePesewas: number, people: number, allowancesPesewas: number },
    organiser: organiser!,
    payers: [{ number: 1, firstName: null as string | null, sharePesewas: shares.shares[0]! }, ...ordered.map((m, i) => ({ number: i + 2, firstName: m.firstName, sharePesewas: shares.shares[i + 1]!, member: m }))]
  }
}

/**
 * A team budget's split (#103, D219, D220): the company (the organiser who
 * booked) pays up to the allowance for each person; everyone on the list
 * whose part is over it pays the rest themselves (or whoever put them on the
 * list does, if they pay); places nobody named stay with the company. Only
 * people with something to pay become payers; all of it is paid at once, so
 * the company makes one payment and gets one receipt.
 */
async function planAllowance(tx: Tx, groupId: string, b: typeof booking.$inferSelect, organiser: typeof bookingPayer.$inferSelect, roster: Array<typeof groupTraveller.$inferSelect>, deadline: Date, min: number) {
  const [g] = await tx.select({ plan: groupPlan.plan, budget: groupPlan.budget }).from(groupPlan).where(eq(groupPlan.id, groupId)).limit(1)
  if (!g?.budget) throw new BookingError(409, 'Set the team\'s budget first.')
  const allowance = allowanceOf(g.budget, b.guests)
  // A trip the host linked to a company record goes by the record's name (#614, D253)
  const company = b.corporateAccountId ? (await tx.select({ name: corporateAccount.name }).from(corporateAccount).where(eq(corporateAccount.id, b.corporateAccountId)).limit(1))[0]?.name ?? g.budget.company : g.budget.company
  const memberIds = [...new Set(roster.map(r => r.memberId).filter((id): id is string => !!id && id !== organiser.groupMemberId))]
  const members = memberIds.length ? await tx.select().from(groupMember).where(and(eq(groupMember.groupId, groupId), inArray(groupMember.id, memberIds), sql`${groupMember.leftAt} is null`)) : []
  // Everyone on the list with a number may pay what they choose beyond the allowance
  const candidates = memberIds.map(id => members.find(m => m.id === id)).filter((m): m is typeof groupMember.$inferSelect => !!m?.phone)
  const index = new Map<string, number>(candidates.map((m, i) => [m.id, i + 1]))
  if (organiser.groupMemberId) index.set(organiser.groupMemberId, 0)
  const people = roster.map(r => ({ id: r.id, skips: r.skips, payer: index.get(r.memberId ?? '') ?? index.get(r.addedBy ?? '') ?? 0 }))
  const lines = await tx.select({ product: bookingLine.productSlug, amountPesewas: bookingLine.amountPesewas, priceBasis: bookingLine.priceBasis }).from(bookingLine).where(eq(bookingLine.bookingId, b.id))
  const r = allowanceShares(b.totalPesewas!, lines.map(l => ({ product: l.product ?? '', amountPesewas: l.amountPesewas })), people, b.guests, new Set(lines.filter(l => l.priceBasis === 'night').map(l => l.product ?? '')), candidates.length + 1, allowance, g.plan.stops ?? [], min)
  if ('error' in r) return { error: r.error } as const
  const paying = candidates.map((m, i) => ({ m, share: r.shares[i + 1]! })).filter(x => x.share > 0)
  if (!paying.length) return { error: `Everyone is within ${company}'s allowance, so the company pays it all: tap I'll pay it all.` } as const
  return {
    deadline,
    pays: 'full' as SplitPays,
    // What of the company's share is the allowances (D220), for its receipt
    teamBudget: { company, allowancePesewas: allowance, people: b.guests, allowancesPesewas: r.allowancesPesewas },
    organiser,
    payers: [{ number: 1, firstName: null as string | null, sharePesewas: r.shares[0]! }, ...paying.map((x, i) => ({ number: i + 2, firstName: x.m.firstName, sharePesewas: x.share, member: x.m }))]
  }
}

/** The shares a split would give, saving nothing */
export async function previewSplit(groupId: string, req: SplitRequest) {
  return getAdminDB().transaction(async (tx) => {
    const { b, now } = await lockBooking(tx, groupId)
    const plan = await planSplit(tx, groupId, req, b, now)
    if ('error' in plan) throw new BookingError(400, plan.error)
    return { deadline: plan.deadline.toISOString(), pays: plan.pays, teamBudget: plan.teamBudget, shares: plan.payers.map(p => ({ number: p.number, firstName: p.firstName, sharePesewas: p.sharePesewas })) }
  })
}

/**
 * Splits the booking: the organiser's row gets their share, the others are
 * added as payers 2, 3… with their share, first name and number, the hold
 * on the places moves to the deadline, all in one transaction under the
 * booking's lock. Audited with the method, the count and the deadline, never
 * a name or number.
 */
export async function startSplit(groupId: string, req: SplitRequest, by: string) {
  const out = await getAdminDB().transaction(async (tx) => {
    const { b, now } = await lockBooking(tx, groupId)
    const plan = await planSplit(tx, groupId, req, b, now)
    if ('error' in plan) throw new BookingError(400, plan.error)
    if (!req.expect || req.expect.join() !== plan.payers.map(p => p.sharePesewas).join()) throw new BookingError(409, 'The shares have changed since you looked (someone changed their choices or the list). Look at them again.')
    // Paying by deposit only when the balance date comes after the deadline (D192); else all at once, kept on the booking
    const policy = b.policy && plan.pays !== splitPaysOf(b) ? { ...b.policy, splitPays: plan.pays } : b.policy
    // A team budget is stored as custom shares with the budget beside it (#103, D219): a dropped share goes to the company
    await tx.update(booking).set({ split: req.method === 'allowance' ? 'custom' : req.method, teamBudget: plan.teamBudget, holdExpiresAt: plan.deadline, policy }).where(eq(booking.id, b.id))
    // The places stay held until the deadline; a hold that already ran out isn't brought back
    await tx.execute(sql`update hold set expires_at = ${plan.deadline.toISOString()}::timestamptz, updated_at = now() where booking_id = ${b.id}::uuid and status = 'active' and expires_at > now()`)
    await tx.update(bookingPayer).set({ sharePesewas: plan.payers[0]!.sharePesewas }).where(eq(bookingPayer.id, plan.organiser.id))
    const others = plan.payers.slice(1) as Array<{ number: number, firstName: string, sharePesewas: number, member: typeof groupMember.$inferSelect }>
    if (others.length) {
      await tx.insert(bookingPayer).values(others.map(p => ({ organizationId: b.organizationId, bookingId: b.id, number: p.number, isOrganiser: false, name: p.firstName, phone: p.member.phone, sharePesewas: p.sharePesewas, groupMemberId: p.member.id })))
    }
    return { code: b.code, deadline: plan.deadline, payers: plan.payers.length }
  })
  await logAuditEvent({ category: 'booking', action: 'booking.split', targetType: 'booking', targetId: out.code, details: JSON.stringify({ method: req.method, payers: out.payers, deadline: out.deadline.toISOString(), by: by.slice(0, 8) }) })
  return out
}

/**
 * The organiser covers payer `number`'s unpaid share (`cover`), or a payer
 * drops out before paying (`drop`): the shares change as `coverShare()` and
 * `dropShare()` say, so they still add up to the total. Only while the
 * booking awaits its shares, before the deadline.
 */
export async function changeShare(groupId: string, number: number, kind: 'cover' | 'drop') {
  const out = await getAdminDB().transaction(async (tx) => {
    const { b, now } = await lockBooking(tx, groupId)
    if (!b.split) throw new BookingError(409, 'The booking isn\'t split.')
    // While the shares are being collected: before the deadline, or, when the occasion pays a split by deposit (#548, D192), after the deposit until it's paid in full
    const collecting = b.status === 'awaiting_payment' || b.status === 'quoted' ? !!b.holdExpiresAt && b.holdExpiresAt.getTime() > now.getTime() : splitPaysOf(b) === 'deposit' && ['confirmed', 'balance_due'].includes(b.status)
    if (!collecting) throw new BookingError(409, 'The shares can\'t change now: the booking is paid, or its time to pay ran out.')
    const payers = await tx.select().from(bookingPayer).where(eq(bookingPayer.bookingId, b.id)).orderBy(asc(bookingPayer.number))
    const trip = tripMoney(await tx.select().from(payment).where(eq(payment.bookingId, b.id)), await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id)))
    const payments = trip.payments
    const refunds = [...trip.refunds, ...await changesOwedBack(tx, b.id)]
    const r = kind === 'cover' ? coverShare(payers, payments, refunds, number) : dropShare(payers, payments, refunds, number, b.split as SplitMethod)
    if ('error' in r) throw new BookingError(409, r.error)
    await applyChanges(tx, r.changes)
    return { code: b.code, moved: r.movedPesewas }
  })
  await logAuditEvent({ category: 'booking', action: kind === 'cover' ? 'booking.share_covered' : 'booking.share_dropped', targetType: 'booking', targetId: out.code, details: JSON.stringify({ payer: number, movedPesewas: out.moved }) })
  return out
}

async function applyChanges(tx: Tx, changes: PayerChange[]) {
  for (const c of changes) {
    await tx.update(bookingPayer).set({ ...(c.sharePesewas !== undefined ? { sharePesewas: c.sharePesewas } : {}), ...(c.status ? { status: c.status } : {}) }).where(eq(bookingPayer.id, c.id))
  }
}

/** The payer row of a group member on the group's booking, if they pay a share */
export async function payerFor(groupId: string, memberId: string) {
  const db = getAdminDB()
  const b = await groupBooking(db, groupId)
  if (!b) return null
  const [p] = await db.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b.id), eq(bookingPayer.groupMemberId, memberId))).limit(1)
  return p ? { booking: b, payer: p } : null
}

/**
 * A member who leaves the plan before paying drops out of the split, so
 * their share goes to the others (D178). Never throws: someone who has paid,
 * or a booking that can't change, stays as it is.
 */
export async function dropOnLeave(groupId: string, memberId: string) {
  const mine = await payerFor(groupId, memberId).catch(() => null)
  if (!mine || mine.payer.number === 1 || mine.payer.status !== 'due' || !mine.booking.split) return
  await changeShare(groupId, mine.payer.number, 'drop').catch(() => {})
}

/** What the group page shows about its booking: the money by payer, first names only */
export async function splitView(groupId: string, memberId: string | null) {
  const db = getAdminDB()
  const found = await groupBooking(db, groupId)
  if (!found) return null
  // The group's trip only: what someone ordered in their flat is theirs to see (#66)
  const b = { ...found, totalPesewas: tripTotal(found) }
  const payers = await db.select({ id: bookingPayer.id, number: bookingPayer.number, name: bookingPayer.name, status: bookingPayer.status, sharePesewas: bookingPayer.sharePesewas, groupMemberId: bookingPayer.groupMemberId }).from(bookingPayer).where(eq(bookingPayer.bookingId, b.id)).orderBy(asc(bookingPayer.number))
  const payments = await db.select({ id: payment.id, payerId: payment.payerId, amountPesewas: payment.amountPesewas, status: payment.status, refundHeldAt: payment.refundHeldAt }).from(payment).where(and(eq(payment.bookingId, b.id), isNull(payment.stayOrderId)))
  const refunds = await db.select({ paymentId: paymentRefund.paymentId, amountPesewas: paymentRefund.amountPesewas, roundedUpPesewas: paymentRefund.roundedUpPesewas, status: paymentRefund.status, reason: paymentRefund.reason, weatherChangeId: paymentRefund.weatherChangeId, priceOffPesewas: paymentRefund.priceOffPesewas }).from(paymentRefund).innerJoin(payment, eq(payment.id, paymentRefund.paymentId)).where(and(eq(paymentRefund.bookingId, b.id), isNull(payment.stayOrderId)))
  // What a cheaper weather change owes back counts as gone from its payer's share (#642)
  const shareRefunds = [...refunds, ...await changesOwedBack(db, b.id)]
  const progress = splitProgress(payers, payments, shareRefunds)
  const due = splitDue(b, splitPaysOf(b), payers, payments, shareRefunds, (await getSplitSettings()).minSharePesewas)
  // What the group has in: what counts toward the shares (extra money sent back is off it already, #690, and what came off the price for a cheaper day, #1062) less every other refund
  const kept = refunds.filter(r => r.status !== 'failed' && !neverOwned(r) && !r.weatherChangeId).reduce((n, r) => n + r.amountPesewas - (r.priceOffPesewas ?? 0), 0)
  const organiserName = payers[0]?.groupMemberId ? (await db.select({ firstName: groupMember.firstName }).from(groupMember).where(eq(groupMember.id, payers[0].groupMemberId)).limit(1))[0]?.firstName : null
  // What the total and each share include (#568, D215): the guest-visible taxes, a share's part in proportion
  const taxes = guestTaxes(b.taxBreakdown as TaxBreakdown | null, (await getTaxSettings()).settings.show)
  // Each share's part, the last taking the remainder so the shares add up to the total's (D225)
  const whole = taxesIncluded(taxes)
  const parts = whole?.pesewas != null && b.totalPesewas ? sharesIncluded(whole.pesewas, progress.rows.map(r => r.sharePesewas), b.totalPesewas) : null
  return {
    code: b.code,
    status: b.status,
    split: (b.teamBudget ? 'allowance' : b.split) as SplitAsk | null,
    /** A team budget's split (#103): the company, the allowance per person and how many it covers */
    teamBudget: b.teamBudget ?? null,
    /** How a split is paid (#548, D192), and what's being collected now: deposit parts, or the shares */
    pays: splitPaysOf(b),
    phase: due.phase,
    depositPesewas: b.depositPesewas,
    balanceDueDate: b.balanceDueDate,
    totalPesewas: b.totalPesewas,
    /** The taxes in the total, as guests may see them (#549, D215); null while none are on */
    taxes,
    deadline: b.holdExpiresAt?.toISOString() ?? null,
    /** A quote's last day (#534): an unsplit quote is paid or split by then */
    quoteValidUntil: b.quoteValidUntil ?? null,
    paidPesewas: Math.max(0, progress.paidPesewas - kept),
    refundedPesewas: refunds.filter(r => r.status === 'processed').reduce((n, r) => n + sentPesewas(r), 0),
    payers: b.split
      ? progress.rows.map((r) => {
          const p = payers.find(x => x.id === r.id)!
          return { number: r.number, firstName: r.number === 1 ? (organiserName ?? 'The organiser') : (p.name ?? 'Guest'), status: r.status, sharePesewas: r.sharePesewas, paidPesewas: r.paidPesewas, leftPesewas: r.leftPesewas, nowPesewas: due.rows.find(x => x.id === r.id)?.nowPesewas ?? 0, me: !!memberId && p.groupMemberId === memberId,
            /** What this share includes (#568): its part of the taxes guests may see; pesewas null when some aren't itemised */
            includes: whole ? { pesewas: parts ? parts[progress.rows.indexOf(r)]! : null } : null }
        })
      : [],
    /** Each payer's row id by number, for the organisers' reminder times (#102); not sent to the page */
    payerIds: payers.map(p => ({ id: p.id, number: p.number })),
    /** Weather changes the group is paying in parts, or that went ahead (#642, D288) */
    changes: b.split ? await groupChanges(b.id) : [],
    started: payments.length > 0,
    /** The member who booked: payer 1, who covers what others don't */
    bookedBy: payers[0]?.groupMemberId ?? null
  }
}

/**
 * The deadline passed before every share was in (D178): the hold sweep has
 * let the places go and marked the booking expired; here everyone who paid
 * gets it back in full. Each refund is reserved under the booking's lock
 * (pending rows say what is owed even if the process stops), then sent;
 * one Paystack refuses is raised for Josh (D83) and never sent again from
 * here (a payment with a failed refund is skipped). Safe to run again: only
 * what's still refundable is refunded.
 */
export async function refundEndedSplits(): Promise<number> {
  const db = getAdminDB()
  const owed = (await db.execute(sql`
    select distinct b.id from booking b join payment p on p.booking_id = b.id
    where b.split is not null and b.status = 'expired' and p.status = 'success'
      and not exists (select 1 from payment_refund r where r.payment_id = p.id and r.status = 'failed')
      and p.amount_pesewas > coalesce((select sum(r.amount_pesewas + r.rounded_up_pesewas) from payment_refund r where r.payment_id = p.id), 0)
  `)).rows as Array<{ id: string }>
  let sent = 0
  for (const { id } of owed) {
    const done = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from booking where id = ${id}::uuid for update`)
      const [b] = await tx.select().from(booking).where(eq(booking.id, id)).limit(1)
      if (!b || b.status !== 'expired' || !b.split) return null
      const pays = await tx.select().from(payment).where(and(eq(payment.bookingId, id), eq(payment.status, 'success')))
      const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, id))
      const prepared: PreparedRefund[] = []
      // A payment with a failed refund is left alone: the refusal was raised for Josh, who checks Paystack before
      // anything is sent again (D83, D84); sending it again every minute could pay twice. What's left of one
      // refunded in part (an extra payment) is refunded now
      for (const p of pays) {
        if (!refunds.some(r => r.paymentId === p.id && r.status === 'failed') && paymentNet(p, refunds).refundable > 0) prepared.push(await prepareRefund(tx, p.id, { reason: 'cancelled' }))
      }
      return { code: b.code, prepared }
    })
    if (!done) continue
    for (const p of done.prepared) {
      try {
        await sendRefund(p, { reason: 'cancelled' })
        sent++
        await raiseAttention({ kind: 'payment_refunded', key: `split_refund:${p.refundId}`, bookingCode: done.code, reference: p.reference, amountPesewas: p.amount, detail: 'The group didn\'t pay every share by the deadline, so the booking ended and this share was refunded in full.' })
      }
      catch (err) {
        // No clear answer (#752): it stays pending, so it isn't sent again, and `sendRefund()` has raised it
        if (err instanceof RefundUnclear) continue
        await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${p.refundId}`, bookingCode: done.code, reference: p.reference, amountPesewas: p.amount, detail: `The group didn't pay every share by the deadline. Paystack refused the refund of this share: ${String((err as Error).message).slice(0, 150)}` })
      }
    }
    await logAuditEvent({ category: 'booking', action: 'booking.split_refunded', targetType: 'booking', targetId: done.code, details: JSON.stringify({ refunds: done.prepared.length, reason: 'shares not all paid by the deadline' }) })
  }
  return sent
}
