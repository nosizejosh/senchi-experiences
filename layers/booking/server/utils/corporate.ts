import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { booking, bookingPayer, corporateAccount, groupPlan, invoice, payment, paymentRefund, product, rateCard, rateCardPrice, theme, type InvoiceContent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { taxBreakdown, taxesFor } from '../../../catalogue/shared/utils/tax'
import { units } from '../../../catalogue/shared/utils/quote'
import { accountProblems, belowFloor, cardOn, cardProblems, floorPrice, invoiceEmail, invoiceKey, invoiceLines, invoiceNumber, invoicePaid, INVOICE_RESEND_MINUTES, chargeInvoice, shareInvoice, shareNote, tidyAccount, type AccountInput, type CardInput, type FloorInput } from '../../shared/utils/corporate'
import { groupShares } from '../../shared/utils/groupShares'
import { bookingMoney, ownedAmounts, paidForTrip, tripMoney } from '../../shared/utils/payments'
import { paidBy } from '../../shared/utils/split'
import { cedis, ghanaDate, receiptSettings } from '../../shared/utils/receipt'
import { bookingTaxTerms } from './bookingTaxes'
import { bookingToken } from './bookingLink'
import { linkKeep } from './retentionPeriods'
import { receivedFor } from './transfers'
import { changesGaveBack, changesOwedBack, unsentSql } from './changesOwedBack'
import { keepCardChange, type CardSaid } from './rateCards'
import { unitsMoved } from '../../shared/utils/rateCardChange'
import { resendInstance } from '~~/server/utils/drivers'
import { sendStatus } from '~~/server/utils/outbox'
import { textPdf } from '~~/server/utils/simplePdf'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { feeRate, PAYSTACK_RULES } from '../../shared/utils/termsFeesRules'
import { COMPANY_LIMITS, COMPANY_RULES } from '../../shared/utils/companyRules'
import { chargeDueOn, owedInAll } from '../../shared/utils/credit'
import { daysBefore } from '../../../catalogue/shared/utils/cancellation'
import type { TaxBreakdown } from '../../../catalogue/shared/utils/tax'

/**
 * Companies, rate cards and invoices (#63, D223, D224). The host comes from
 * the address and the caller's access is checked by the route first. A
 * company's billing email is a person's: never logged or audited.
 */

export class CorporateError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) { super(message) }
}

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const today = () => new Date().toISOString().slice(0, 10)

/** A host's companies, with the card in force today and how many invoices each has */
export async function listAccounts(orgId: string) {
  const db = getAdminDB()
  const day = today()
  // "corporate_account"."id" spelt out: Drizzle prints ${corporateAccount.id} as a bare "id", which inside these subqueries means the card's, booking's or invoice's own id
  const rows = await db.select({
    id: corporateAccount.id,
    name: corporateAccount.name,
    tin: corporateAccount.tin,
    active: corporateAccount.active,
    cardFrom: sql<string | null>`(select c.valid_from::text from rate_card c where c.account_id = "corporate_account"."id" and ${day}::date between c.valid_from and c.valid_to limit 1)`,
    cardTo: sql<string | null>`(select c.valid_to::text from rate_card c where c.account_id = "corporate_account"."id" and ${day}::date between c.valid_from and c.valid_to limit 1)`,
    bookings: sql<number>`(select count(*)::int from booking b where b.corporate_account_id = "corporate_account"."id")`,
    invoices: sql<number>`(select count(*)::int from invoice i where i.account_id = "corporate_account"."id" and i.status = 'issued')`
  }).from(corporateAccount).where(eq(corporateAccount.organizationId, orgId)).orderBy(desc(corporateAccount.active), asc(corporateAccount.name)).limit(500)
  return rows.map(r => ({ ...r, bookings: Number(r.bookings), invoices: Number(r.invoices), card: r.cardFrom ? { validFrom: r.cardFrom, validTo: r.cardTo! } : null }))
}

/** What each of the host's products costs us per unit, for card floors (D223): the partner's share from the catalogue, and the taxes on its kind under today's settings */
async function productCosts(orgId: string, ids: string[] | null) {
  const r = await getAdminDB().execute(sql`
    select p.id, p.slug, p.name, p.kind, p.price_basis, p.status, p.guest_price_pesewas, greatest(p.weekend_guest_price_pesewas, p.peak_guest_price_pesewas) as dearest_price_pesewas,
      case when p.supplier_organization_id = p.organization_id then 0
        when coalesce(pa.rate_basis, 'net_rate') = 'commission'
          then p.guest_price_pesewas - round(p.guest_price_pesewas * coalesce(p.commission_percent, pa.commission_percent, 0) / 100.0)
        else p.net_rate_pesewas end as partner_pesewas,
      -- A card's price is for any night (#209, D313), so a stay's floor covers its dearest night's partner rate
      case when p.supplier_organization_id = p.organization_id then 0
        when coalesce(pa.rate_basis, 'net_rate') = 'commission'
          then greatest(p.weekend_guest_price_pesewas, p.peak_guest_price_pesewas) - round(greatest(p.weekend_guest_price_pesewas, p.peak_guest_price_pesewas) * coalesce(p.commission_percent, pa.commission_percent, 0) / 100.0)
        else greatest(p.weekend_rate_pesewas, p.peak_rate_pesewas) end as dearest_pesewas
    from product p left join partnership pa on pa.id = p.partnership_id
    where p.organization_id = ${orgId}::uuid ${ids ? sql`and p.id in ${ids.length ? sql`(${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)})` : sql`(null)`}` : sql`and p.status <> 'unpublished'`}
    order by p.name`)
  const tax = (await getTaxSettings()).settings
  // Paystack's fee from System → Payments (#659): the floor is what loses nothing at today's fee
  const fee = feeRate(await rulesNow(PAYSTACK_RULES))
  return (r.rows as Array<Record<string, unknown>>).map((x) => {
    // A partner's product with no rate yet (a draft the quote path prices by hand) has no floor until it has one
    const floor: FloorInput | null = x.partner_pesewas == null ? null : { partnerPesewas: Math.max(Number(x.partner_pesewas), Number(x.dearest_pesewas ?? 0)), taxes: taxesFor(String(x.kind), tax), fee }
    return { id: String(x.id), slug: String(x.slug), name: String(x.name), kind: String(x.kind), priceBasis: String(x.price_basis), status: String(x.status), guestPricePesewas: x.guest_price_pesewas == null ? null : Number(x.guest_price_pesewas), dearestPricePesewas: x.dearest_price_pesewas == null ? null : Number(x.dearest_price_pesewas), floor, floorPesewas: floor ? floorPrice(floor) : null }
  })
}

/** One company with its cards and their prices, and the products a card can price (drafts too: a team day's stops are often priced only by quote) with their floors */
export async function getAccount(orgId: string, id: string) {
  const db = getAdminDB()
  const [a] = await db.select().from(corporateAccount).where(and(eq(corporateAccount.id, id), eq(corporateAccount.organizationId, orgId))).limit(1)
  if (!a) throw new CorporateError(404, 'Company not found')
  const cards = await db.select().from(rateCard).where(eq(rateCard.accountId, id)).orderBy(desc(rateCard.validFrom))
  const prices = cards.length ? await db.select().from(rateCardPrice).where(inArray(rateCardPrice.rateCardId, cards.map(c => c.id))) : []
  const products = await productCosts(orgId, null)
  const named = await productCosts(orgId, [...new Set(prices.map(p => p.productId))])
  const byId = new Map([...products, ...named].map(p => [p.id, p]))
  const invoices = await db.select({ number: invoice.number, status: invoice.status, totalPesewas: invoice.totalPesewas, issuedAt: invoice.issuedAt, bookingCode: booking.code })
    .from(invoice).innerJoin(booking, eq(booking.id, invoice.bookingId)).where(eq(invoice.accountId, id)).orderBy(desc(invoice.issuedAt)).limit(100)
  return {
    account: { id: a.id, name: a.name, address: a.address, tin: a.tin, billingEmail: a.billingEmail, notes: a.notes, active: a.active, defaultAllowancePesewas: a.defaultAllowancePesewas },
    trips: await tripsOf(orgId, id),
    cards: cards.map(c => ({
      id: c.id,
      validFrom: c.validFrom,
      validTo: c.validTo,
      note: c.note,
      updatedAt: c.updatedAt.toISOString(),
      inForce: c.validFrom <= today() && today() <= c.validTo,
      prices: prices.filter(p => p.rateCardId === c.id).map((p) => {
        const pr = byId.get(p.productId)
        return { productId: p.productId, slug: pr?.slug ?? '', name: pr?.name ?? '', priceBasis: pr?.priceBasis ?? '', unitPricePesewas: p.unitPricePesewas, guestPricePesewas: pr?.guestPricePesewas ?? null, dearestPricePesewas: pr?.dearestPricePesewas ?? null, floorPesewas: pr?.floorPesewas ?? null }
      }).sort((x, y) => x.name.localeCompare(y.name))
    })),
    products: products.map(({ floor: _f, ...p }) => p),
    invoices
  }
}

/**
 * A company's trips, the latest 100 (#614, D253): each booking named for it,
 * with what the company paid towards it, less refunds, and on credit those on their way too (#844, D342). On a team trip split
 * by its budget that is the company's own share (payer 1's payments); on any
 * other booking, everything the booking received.
 */
export async function tripsOf(orgId: string, accountId: string) {
  const r = await getAdminDB().execute(sql`
    select b.code, b.on_date::text as on_date, b.status, b.total_pesewas - b.in_stay_pesewas as total_pesewas, b.guests,
      (b.team_budget is not null and b.split is not null) as team,
      coalesce((select sum(p.amount_pesewas - coalesce((select sum(f.amount_pesewas) from payment_refund f where f.payment_id = p.id and (f.status = 'processed' or (f.status = 'pending' and b.on_credit_at is not null))), 0))
        from payment p where p.booking_id = b.id and p.status = 'success' and p.stay_order_id is null and p.refund_held_at is null
          and (b.team_budget is null or b.split is null or p.payer_id = (select y.id from booking_payer y where y.booking_id = b.id and y.number = 1))), 0)::int
      + coalesce((select sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end) from bank_transfer t where t.booking_id = b.id and t.status = 'received'), 0)::int
      - case when b.on_credit_at is null then 0 else ${unsentSql(sql`b.id`)} end as paid,
      b.on_credit_at is not null as on_credit, b.credit_due_on::text as credit_due_on
    from booking b where b.corporate_account_id = ${accountId}::uuid and b.organization_id = ${orgId}::uuid
    order by b.on_date desc, b.created_at desc limit 100`)
  return (r.rows as Array<{ code: string, on_date: string, status: string, total_pesewas: number | null, guests: number, team: boolean, paid: number, on_credit: boolean, credit_due_on: string | null }>).map(x => ({
    code: x.code, onDate: x.on_date, status: x.status, guests: Number(x.guests), totalPesewas: x.total_pesewas == null ? null : Number(x.total_pesewas),
    /** A team trip split by its budget: the company pays its share, not the whole */
    team: !!x.team,
    paidPesewas: Math.max(0, Number(x.paid)),
    /** On credit (#583, D254): the day what's left is due */
    creditDueOn: x.on_credit ? x.credit_due_on : null
  }))
}

/** Adds or changes a company (owners and admins) */
export async function saveAccount(orgId: string, id: string | null, input: AccountInput, by: string) {
  const a = tidyAccount(input)
  const db = getAdminDB()
  // System → Bookings' bounds now (#663), for a new allowance: one already granted is kept through other changes, inside the database's own limits (#687)
  const [was] = id ? await db.select({ allowance: corporateAccount.defaultAllowancePesewas }).from(corporateAccount).where(and(eq(corporateAccount.id, id), eq(corporateAccount.organizationId, orgId))).limit(1) : []
  const kept = !!was && was.allowance === a.defaultAllowancePesewas
  const problems = accountProblems(a, kept ? COMPANY_LIMITS : await rulesNow(COMPANY_RULES))
  if (problems.length) throw new CorporateError(422, problems[0]!.message, { problems })
  const isNew = !id
  if (id) {
    const [done] = await db.update(corporateAccount).set(a).where(and(eq(corporateAccount.id, id), eq(corporateAccount.organizationId, orgId))).returning({ id: corporateAccount.id })
    if (!done) throw new CorporateError(404, 'Company not found')
  }
  else {
    const [same] = await db.select({ id: corporateAccount.id }).from(corporateAccount).where(and(eq(corporateAccount.organizationId, orgId), sql`lower(${corporateAccount.name}) = lower(${a.name})`)).limit(1)
    if (same) throw new CorporateError(409, `${a.name} is already a company here.`, { id: same.id })
    ;[{ id }] = await db.insert(corporateAccount).values({ ...a, organizationId: orgId, createdBy: by }).returning({ id: corporateAccount.id }) as [{ id: string }]
  }
  // The company's name and TIN only: never the billing email (a person's)
  await logAuditEvent({ userId: by, category: 'booking', action: isNew ? 'company.added' : 'company.saved', targetType: 'corporate_account', targetId: id!, details: JSON.stringify({ name: a.name, tin: a.tin, active: a.active, defaultAllowancePesewas: a.defaultAllowancePesewas }) })
  return { id: id! }
}

/**
 * Adds or changes a company's rate card (D223): dates within System → Bookings' months, no
 * overlap with its other cards (checked under a lock on the company), only
 * the host's own products, and no price below what the product costs us
 * (the partner's share, Paystack's fee and the taxes in it): 422 names each
 * one with its lowest price.
 */
export async function saveCard(orgId: string, accountId: string, cardId: string | null, input: CardInput, by: string, said: CardSaid = {}) {
  const db = getAdminDB()
  const prices = (input.prices ?? []).map(p => ({ productId: String(p.productId), unitPricePesewas: Number(p.unitPricePesewas) }))
  const card = { validFrom: input.validFrom, validTo: input.validTo, note: input.note?.trim() || null, prices }
  const costs = await productCosts(orgId, prices.map(p => p.productId))
  if (costs.length !== new Set(prices.map(p => p.productId)).size) throw new CorporateError(422, 'Price only this host\'s own products.')
  const off = costs.filter(c => c.status === 'unpublished')
  if (off.length) throw new CorporateError(422, `${off.map(c => c.name).join(', ')} ${off.length === 1 ? 'is' : 'are'} unpublished: take ${off.length === 1 ? 'it' : 'them'} off the card.`, { unpublished: off.map(c => c.id) })
  const low = belowFloor(prices, new Map(costs.filter(c => c.floor).map(c => [c.id, { name: c.name, floor: c.floor! }])))
  // How long a card may run, System → Bookings (#663): read before the transaction
  const { cardMaxMonths } = await rulesNow(COMPANY_RULES)
  const out = await db.transaction(async (tx) => {
    const [a] = (await tx.execute(sql`select id, name from corporate_account where id = ${accountId}::uuid and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string, name: string }>
    if (!a) throw new CorporateError(404, 'Company not found')
    const others = (await tx.select({ id: rateCard.id, validFrom: rateCard.validFrom, validTo: rateCard.validTo }).from(rateCard).where(eq(rateCard.accountId, accountId)))
    if (cardId && !others.some(o => o.id === cardId)) throw new CorporateError(404, 'Card not found')
    // A card already agreed keeps its dates through a change of prices or note (#663): the months in force apply to new dates
    const stored = cardId ? others.find(o => o.id === cardId) : null
    const sameDates = !!stored && stored.validFrom === card.validFrom && stored.validTo === card.validTo
    const problems = cardProblems(card, others, cardId, sameDates ? COMPANY_LIMITS.cardMaxMonths : cardMaxMonths)
    if (problems.length) throw new CorporateError(422, problems[0]!.message, { problems })
    if (low.length) throw new CorporateError(422, `Below what it costs us: ${low.map(l => `${l.name} (at least GH₵${(l.minPesewas / 100).toFixed(2)})`).join(', ')}.`, { below: low })
    // What each price is for, read again under a lock the product's own save waits for (after the company's, as it takes them): a draft on no card can change it unasked (#1003)
    const now = prices.length ? await tx.select({ id: product.id, name: product.name, priceBasis: product.priceBasis }).from(product).where(inArray(product.id, prices.map(p => p.productId))).orderBy(asc(product.id)).for('share') : []
    // Nothing watched over the unit of a card that is over, so each price says what it is for, as on a new card
    const over = !!stored && stored.validTo < new Date().toISOString().slice(0, 10)
    const onCard = new Set(cardId && !over ? (await tx.select({ id: rateCardPrice.productId }).from(rateCardPrice).where(eq(rateCardPrice.rateCardId, cardId))).map(r => r.id) : [])
    const { missing, moved } = unitsMoved(input.prices, new Map(now.map(p => [p.id, p])), onCard)
    if (missing) throw new CorporateError(400, 'Reload the page, then save the card again.')
    if (moved.length) throw new CorporateError(409, `${moved.join(' ')} Reload the page and look at ${moved.length === 1 ? 'its price' : 'their prices'} again.`)
    const { id, changes } = await keepCardChange(tx, { accountId, cardId, card, names: now, by, said })
    if (cardId) await tx.update(rateCard).set({ validFrom: card.validFrom, validTo: card.validTo, note: card.note }).where(eq(rateCard.id, id))
    else await tx.insert(rateCard).values({ id, organizationId: orgId, accountId, validFrom: card.validFrom, validTo: card.validTo, note: card.note, createdBy: by })
    await tx.delete(rateCardPrice).where(eq(rateCardPrice.rateCardId, id))
    await tx.insert(rateCardPrice).values(prices.map(p => ({ organizationId: orgId, rateCardId: id, productId: p.productId, unitPricePesewas: p.unitPricePesewas })))
    return { id, name: a.name, changes }
  })
  const slugOf = new Map(costs.map(c => [c.id, c.slug]))
  await logAuditEvent({ userId: by, category: 'booking', action: cardId ? 'company.card_changed' : 'company.card_added', targetType: 'corporate_account', targetId: accountId, details: JSON.stringify({ company: out.name, validFrom: card.validFrom, validTo: card.validTo, prices: Object.fromEntries(prices.map(p => [slugOf.get(p.productId) ?? p.productId, p.unitPricePesewas])), ...(out.changes.length ? { reason: said.reason?.trim(), changes: out.changes.map(c => `${c.label}: ${c.before} → ${c.after}`) } : {}) }) })
  return { id: out.id }
}

export interface CardStop { unitPesewas: number, units: number | null, unitLabel: string }

/**
 * The card prices for a company's booking, by product slug, on the trip's day
 * (D223), with the units each stop needs for the group: a draft stop on the
 * quote path has none laid out yet, so they come from the product's own price
 * basis (the quote engine's `units()`), for those of the group it is for
 * (#915), a stay for the nights from its own day. Empty with no company or no card that day.
 */
export async function cardPricesFor(b: { id: string, organizationId: string, corporateAccountId: string | null, onDate: string, guests: number, nights: number | null }): Promise<Record<string, CardStop>> {
  if (!b.corporateAccountId) return {}
  const db = getAdminDB()
  const cards = await db.select({ id: rateCard.id, validFrom: rateCard.validFrom, validTo: rateCard.validTo }).from(rateCard).where(and(eq(rateCard.accountId, b.corporateAccountId), eq(rateCard.organizationId, b.organizationId)))
  const card = cardOn(cards, b.onDate)
  if (!card) return {}
  const r = await db.execute(sql`select p.slug, p.price_basis, p.min_guests, p.max_guests, c.unit_price_pesewas, (select min(l.day) from booking_line l where l.booking_id = ${b.id}::uuid and l.product_slug = p.slug) as day from rate_card_price c join product p on p.id = c.product_id where c.rate_card_id = ${card.id}::uuid`)
  // Which of them are beds, by the product: a draft stop's line has no price basis yet
  const lines = (await db.execute(sql`select l.product_slug as "productSlug", coalesce(l.price_basis, p.price_basis) as "priceBasis", l.guests from booking_line l left join product p on p.slug = l.product_slug and p.organization_id = l.organization_id where l.booking_id = ${b.id}::uuid and l.status not in ('cancelled', 'declined') order by l.sort_order`)).rows as Parameters<typeof groupShares>[0]
  const few = groupShares(lines, b.guests)
  return Object.fromEntries((r.rows as Array<{ slug: string, price_basis: string, min_guests: number, max_guests: number | null, unit_price_pesewas: number, day: number | null }>).map((x) => {
    const u = units({ priceBasis: x.price_basis as never, minGuests: Number(x.min_guests), maxGuests: x.max_guests == null ? null : Number(x.max_guests) }, few.get(x.slug) ?? b.guests, x.price_basis === 'night' ? Math.max(1, (b.nights ?? 1) - Number(x.day ?? 0)) : b.nights ?? 1)
    return [x.slug, { unitPesewas: Number(x.unit_price_pesewas), units: u.units, unitLabel: u.unitLabel }]
  }))
}

/** Ended (D223, D224): cancelled, refunded or let go. A completed trip hasn't: it can still be invoiced */
const ENDED = ['cancelled', 'refunded', 'expired']

/**
 * Names the company a booking is for, or none (D223). Not on a booking that
 * has ended, and not while it has an invoice in force: void that first, so
 * an invoice never names the wrong company.
 */
export async function setBookingCompany(orgId: string, code: string, accountId: string | null, by: string) {
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    const [b] = (await tx.execute(sql`select id, status, corporate_account_id, group_plan_id, team_budget, on_credit_at from booking where code = ${code} and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string, status: string, corporate_account_id: string | null, group_plan_id: string | null, team_budget: { company: string } | null, on_credit_at: Date | null }>
    if (!b) throw new CorporateError(404, 'Booking not found')
    // Its debt counts against this company's credit (#583, D254): the company stays as long as the booking does
    if (b.on_credit_at && (b.corporate_account_id ?? null) !== accountId) throw new CorporateError(409, 'This booking is on credit with its company, so the company can\'t change.')
    if (ENDED.includes(b.status)) throw new CorporateError(409, `This booking is ${b.status}; its company can't change now.`)
    if ((b.corporate_account_id ?? null) === accountId) return null
    const [open] = await tx.select({ number: invoice.number }).from(invoice).where(and(eq(invoice.bookingId, b.id), eq(invoice.status, 'issued'))).limit(1)
    if (open) throw new CorporateError(409, `Invoice ${open.number} names the company now. Void it first, then change the company.`)
    let name: string | null = null
    let allowance: number | null = null
    if (accountId) {
      const [a] = await tx.select({ name: corporateAccount.name, active: corporateAccount.active, allowance: corporateAccount.defaultAllowancePesewas }).from(corporateAccount).where(and(eq(corporateAccount.id, accountId), eq(corporateAccount.organizationId, orgId))).limit(1)
      if (!a) throw new CorporateError(404, 'Company not found')
      if (!a.active) throw new CorporateError(409, `${a.name} is marked inactive. Make it active first.`)
      name = a.name
      allowance = a.allowance
    }
    // A team trip (#614, D253): the plan's budget, if it has one, names the company the organisers typed
    // Locked, so an organiser's budget saved at the same moment isn't overwritten by the company's default
    const [plan] = b.group_plan_id ? await tx.select({ id: groupPlan.id, budget: groupPlan.budget }).from(groupPlan).where(eq(groupPlan.id, b.group_plan_id)).limit(1).for('update') : []
    // A split's budget names the record while linked, and the plan's typed name again once the link is off
    const teamBudget = b.team_budget ? { ...b.team_budget, company: name ?? plan?.budget?.company ?? b.team_budget.company } : undefined
    await tx.update(booking).set({ corporateAccountId: accountId, ...(teamBudget ? { teamBudget: teamBudget as typeof booking.$inferInsert['teamBudget'] } : {}) }).where(eq(booking.id, b.id))
    // A plan with no budget takes the company's default allowance; one with a budget keeps it (organisers change it per trip)
    let budgetSet = false
    if (plan && !plan.budget && name && allowance != null) {
      await tx.update(groupPlan).set({ budget: { company: name.slice(0, 60), perPersonPesewas: allowance, totalPesewas: null }, version: sql`${groupPlan.version} + 1` }).where(eq(groupPlan.id, plan.id))
      budgetSet = true
    }
    else if (plan) await tx.update(groupPlan).set({ version: sql`${groupPlan.version} + 1` }).where(eq(groupPlan.id, plan.id))
    return { name, budgetSet, allowance }
  })
  if (out) await logAuditEvent({ userId: by, category: 'booking', action: out.name ? 'booking.company_set' : 'booking.company_removed', targetType: 'booking', targetId: code, details: JSON.stringify(out.name ? { company: out.name, ...(out.budgetSet ? { teamAllowancePesewas: out.allowance } : {}) } : {}) })
  return { company: out?.name ?? undefined, teamBudgetSet: out?.budgetSet ?? false }
}

/** What an invoice for this booking says now (D224): the company, every line with its taxes under the booking's own terms, the totals and when to pay */
async function contentFor(tx: Tx | Db, b: typeof booking.$inferSelect, po: string | null): Promise<InvoiceContent> {
  const [a] = await tx.select().from(corporateAccount).where(eq(corporateAccount.id, b.corporateAccountId!)).limit(1)
  if (b.cancelChargePesewas && b.cancelledAt) {
    // Cancelled on credit (#632, D287): what the terms keep, not the trip
    const [named] = await tx.select({ name: theme.name }).from(theme).where(eq(theme.slug, b.themeSlug)).limit(1)
    const cancelledOn = b.cancelledAt.toISOString().slice(0, 10)
    const charge = chargeInvoice({ chargePesewas: b.cancelChargePesewas, totalPesewas: b.totalPesewas ?? 0, taxes: (b.taxBreakdown as TaxBreakdown | null)?.taxes ?? [], cancelledOn, tripDate: b.onDate, daysBefore: Math.max(0, daysBefore(b.onDate, cancelledOn)) })
    return {
      seller: { name: receiptSettings().sellerName, tin: bookingTaxTerms(b.taxTerms).vatNumber || null },
      buyer: { name: a!.name, address: a!.address, tin: a!.tin },
      po,
      booking: { code: b.code, occasion: named?.name ?? b.themeSlug, date: b.onDate, nights: b.nights, guests: b.guests },
      ...charge,
      discountPesewas: 0,
      depositPesewas: null,
      balancePesewas: null,
      balanceDueDate: null,
      payBy: null,
      terms: b.policy?.wording?.cancellation ?? null,
      cancellation: true
    }
  }
  const lines = (await tx.execute(sql`
    select l.label, l.on_date::text as on_date, l.units, l.unit_label, l.amount_pesewas, p.kind from booking_line l left join product p on p.id = l.product_id
    where l.booking_id = ${b.id}::uuid and l.status not in ('cancelled', 'declined')
      -- What a guest paid for in their flat is their own (#66); on the company's credit it is the company's (#723, D336)
      and (l.stay_order_id is null or exists (select 1 from stay_order o where o.id = l.stay_order_id and o.on_credit)) order by l.created_at, l.id`)).rows as Array<{ label: string, on_date: string, units: number | null, unit_label: string | null, amount_pesewas: number | null, kind: string | null }>
  // The same split the booking keeps (refreshBookingTaxes), worked out under its own terms
  const terms = bookingTaxTerms(b.taxTerms)
  const split = taxBreakdown(lines.map(l => ({ kind: l.kind, amountPesewas: l.amount_pesewas })), b.discountPesewas, terms)
  const byIndex = new Map(split.lines.map(l => [l.index, l]))
  const [named] = await tx.select({ name: theme.name }).from(theme).where(eq(theme.slug, b.themeSlug)).limit(1)
  const taxes = split.taxes.map(x => ({ label: x.label, rateBp: x.rateBp, amountPesewas: x.amountPesewas }))
  // A team trip split by its budget (#614, D253): the company's share only, never the team's own extras
  const share = b.teamBudget && b.split ? (await tx.select({ sharePesewas: bookingPayer.sharePesewas }).from(bookingPayer).where(and(eq(bookingPayer.bookingId, b.id), eq(bookingPayer.number, 1))).limit(1))[0]?.sharePesewas : null
  if (share != null && b.teamBudget) {
    const t = b.teamBudget
    const part = shareInvoice({ sharePesewas: share, totalPesewas: split.totalPesewas, taxes, allowancesPesewas: t.allowancesPesewas ?? null, allowancePesewas: t.allowancePesewas, people: t.people, date: b.onDate })
    return {
      seller: { name: receiptSettings().sellerName, tin: terms.vatNumber || null },
      buyer: { name: a!.name, address: a!.address, tin: a!.tin },
      po,
      booking: { code: b.code, occasion: named?.name ?? b.themeSlug, date: b.onDate, nights: b.nights, guests: b.guests },
      lines: part.lines,
      discountPesewas: 0,
      totalPesewas: part.totalPesewas,
      netPesewas: part.netPesewas,
      taxes: part.taxes,
      // A team budget is paid all at once (D220)
      depositPesewas: null,
      balancePesewas: null,
      balanceDueDate: null,
      payBy: ['quoted', 'awaiting_payment'].includes(b.status) ? b.holdExpiresAt?.toISOString().slice(0, 10) ?? null : ['confirmed', 'balance_due'].includes(b.status) ? b.balanceDueDate /* more to pay after a move (#965) */ : null,
      terms: b.policy?.wording?.summary ?? null,
      note: shareNote(a!.name),
      share: { payer: 1 }
    }
  }
  return {
    seller: { name: receiptSettings().sellerName, tin: terms.vatNumber || null },
    buyer: { name: a!.name, address: a!.address, tin: a!.tin },
    po,
    booking: { code: b.code, occasion: named?.name ?? b.themeSlug, date: b.onDate, nights: b.nights, guests: b.guests },
    lines: lines.flatMap((l, i) => {
      const t = byIndex.get(i)
      if (!t || l.amount_pesewas == null) return []
      return [{ label: l.label, date: l.on_date, units: l.units, unitLabel: l.unit_label, amountPesewas: l.amount_pesewas, netPesewas: t.netPesewas, taxes: t.taxes.map(x => ({ label: x.label, rateBp: x.rateBp, amountPesewas: x.amountPesewas })) }]
    }),
    discountPesewas: b.discountPesewas,
    totalPesewas: split.totalPesewas,
    netPesewas: split.netPesewas,
    taxes,
    depositPesewas: b.depositPesewas,
    balancePesewas: b.balancePesewas,
    balanceDueDate: b.balancePesewas ? b.balanceDueDate : null,
    payBy: b.status === 'quoted' ? b.quoteValidUntil : null,
    terms: b.policy?.wording?.summary ?? null
  }
}

/** Statuses a booking can be invoiced in: priced and not ended */
const INVOICEABLE = ['quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed']

/**
 * Issues the booking's invoice (D224): numbered next in 82Brands' one series
 * for the year, under a lock, so numbers never repeat or skip. If one is in
 * force and says the same, that one stands (409 names it). If the booking
 * changed since (a new quote, a move, money off), the old one is void,
 * naming the new one, in the same transaction.
 */
export async function issueInvoice(orgId: string, code: string, o: { po?: string | null, by: string }) {
  const db = getAdminDB()
  const po = o.po?.trim() || null
  const out = await db.transaction(async (tx) => {
    const [found] = (await tx.execute(sql`select id from booking where code = ${code} and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string }>
    if (!found) throw new CorporateError(404, 'Booking not found')
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    if (!b!.corporateAccountId) throw new CorporateError(409, 'Name the company this booking is for first.')
    // A cancelled booking's charge can be invoiced again, if its invoice was voided by hand (#632)
    if (!(INVOICEABLE.includes(b!.status) || b!.cancelChargePesewas) || !b!.totalPesewas) throw new CorporateError(409, b!.status === 'requested' ? 'Quote it first: an invoice needs a price.' : `This booking is ${b!.status}; it can't be invoiced.`)
    // A group that split the bill pays its own shares: only a team budget's split leaves the company a share to invoice (#614, D253)
    if (b!.split && !b!.teamBudget) throw new CorporateError(409, 'The group split this booking between them and each pays their own share, so there is no company invoice. Only a split by a team budget leaves the company a share to invoice.')
    // The seller's name comes from configuration (D101), never from code: no invoice without it
    if (!receiptSettings().sellerName) throw new CorporateError(409, 'The seller\'s name isn\'t set (NUXT_PUBLIC_SELLER_NAME), so no invoice can be issued.')
    const content = await contentFor(tx, b!, po)
    if (content.totalPesewas <= 0) throw new CorporateError(409, 'There is nothing to invoice.')
    const [open] = await tx.select().from(invoice).where(and(eq(invoice.bookingId, b!.id), eq(invoice.status, 'issued'))).limit(1)
    if (open && invoiceKey(open.content as unknown as Record<string, unknown>) === invoiceKey(content as unknown as Record<string, unknown>)) {
      throw new CorporateError(409, `Invoice ${open.number} already says this. Download it, or change the booking first.`, { number: open.number })
    }
    return placeInvoice(tx, b!, content, open ?? null, 'Replaced: the booking changed.', o.by)
  })
  await auditInvoice(code, out, o.by)
  return out
}

interface PlacedInvoice { number: string, replaced: string | null, totalPesewas: number, company: string }

/** Numbers and keeps an invoice inside `tx`, which holds the booking's lock; the one in force becomes void, naming it */
async function placeInvoice(tx: Tx, b: typeof booking.$inferSelect, content: InvoiceContent, open: { id: string, number: string } | null, voidReason: string, by: string | null): Promise<PlacedInvoice> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('invoice.number'))`)
  const year = Number(new Date().toISOString().slice(0, 4))
  const [{ seq }] = (await tx.execute(sql`select coalesce(max(seq), 0)::int + 1 as seq from invoice where year = ${year}`)).rows as Array<{ seq: number }>
  const number = invoiceNumber(year, seq!)
  if (open) {
    const [was] = await tx.update(invoice).set({ status: 'void', voidedAt: new Date(), voidedBy: by, voidReason, replacedBy: number })
      .where(and(eq(invoice.id, open.id), eq(invoice.status, 'issued'))).returning({ id: invoice.id })
    // Voided by hand a moment ago: that void stands; issue again and this one is simply the new invoice
    if (!was) throw new CorporateError(409, `${open.number} was just voided. Look again, then issue the invoice.`)
  }
  await tx.insert(invoice).values({ organizationId: b.organizationId, bookingId: b.id, accountId: b.corporateAccountId!, year, seq: seq!, number, content, totalPesewas: content.totalPesewas, issuedBy: by })
  return { number, replaced: open?.number ?? null, totalPesewas: content.totalPesewas, company: content.buyer.name }
}

/**
 * Settles a booking on credit that has just been cancelled inside `tx`
 * (#632, D287, when System → Bookings has the app invoice the charge): the
 * charge is kept on the booking and due by its own net days from today; the
 * invoice in force is void, replaced by one for the charge, or by none when
 * nothing is kept. The company's earlier reminders were for the trip, so
 * they start again. `b` is the booking as it was.
 */
export async function settleCreditCancel(tx: Tx, b: typeof booking.$inferSelect, chargePesewas: number, by: string | null): Promise<{ invoice: PlacedInvoice | null, voided: string | null, dueOn: string | null }> {
  const now = new Date()
  const dueOn = chargePesewas > 0 && b.creditDueOn ? chargeDueOn({ onDate: b.onDate, nights: b.nights, creditDueOn: b.creditDueOn }, now.toISOString().slice(0, 10)) : null
  await tx.update(booking).set({ cancelChargePesewas: chargePesewas, creditReminders: null, ...(dueOn ? { creditDueOn: dueOn, balanceDueDate: dueOn } : {}) }).where(eq(booking.id, b.id))
  const [open] = await tx.select().from(invoice).where(and(eq(invoice.bookingId, b.id), eq(invoice.status, 'issued'))).limit(1)
  if (chargePesewas <= 0) {
    if (open) await tx.update(invoice).set({ status: 'void', voidedAt: now, voidedBy: by, voidReason: 'The booking was cancelled, with nothing to charge.' }).where(eq(invoice.id, open.id))
    return { invoice: null, voided: open?.number ?? null, dueOn: null }
  }
  if (!receiptSettings().sellerName) throw new CorporateError(409, 'The seller\'s name isn\'t set (NUXT_PUBLIC_SELLER_NAME), so the charge can\'t be invoiced and nothing was cancelled.')
  const [fresh] = await tx.select().from(booking).where(eq(booking.id, b.id)).limit(1)
  const [last] = open ? [open] : await tx.select().from(invoice).where(eq(invoice.bookingId, b.id)).orderBy(desc(invoice.issuedAt)).limit(1)
  const content = await contentFor(tx, fresh!, last?.content.po ?? null)
  return { invoice: await placeInvoice(tx, fresh!, content, open ?? null, 'Replaced: the booking was cancelled.', by), voided: null, dueOn }
}

/** The history of what `settleCreditCancel()` did, after the commit */
export async function auditCreditCancel(code: string, done: Awaited<ReturnType<typeof settleCreditCancel>>, by: string | null) {
  if (done.voided) await logAuditEvent({ userId: by ?? undefined, category: 'booking', action: 'invoice.voided', targetType: 'booking', targetId: code, details: JSON.stringify({ invoice: done.voided, reason: 'cancelled, nothing to charge' }) })
  if (done.invoice) await auditInvoice(code, done.invoice, by)
}

async function auditInvoice(code: string, out: PlacedInvoice, by: string | null) {
  const o = { by: by ?? undefined }
  if (out.replaced) await logAuditEvent({ userId: o.by, category: 'booking', action: 'invoice.voided', targetType: 'booking', targetId: code, details: JSON.stringify({ invoice: out.replaced, reason: `replaced by ${out.number}` }) })
  await logAuditEvent({ userId: o.by, category: 'booking', action: 'invoice.issued', targetType: 'booking', targetId: code, details: JSON.stringify({ invoice: out.number, company: out.company, totalPesewas: out.totalPesewas }) })
}

/**
 * The company's invoice with what its guests ordered (#723, D336): the
 * morning after a stay on credit ends, the invoice in force is replaced once
 * by one that says everything. During the stay it is left alone, so a company
 * isn't sent a new number for each breakfast; staff can issue it by hand at
 * any time. One voided by hand is never brought back. Run every minute.
 */
/** The same lines, whatever order their keys were stored in */
const inOrder = (x: unknown): unknown => Array.isArray(x) ? x.map(inOrder) : x && typeof x === 'object' ? Object.entries(x).sort(([p], [q]) => p < q ? -1 : 1).map(([k, v]) => [k, inOrder(v)]) : x
const sameLines = (a: object[], b: object[]) => JSON.stringify(inOrder(a)) === JSON.stringify(inOrder(b))
export async function invoiceStayOrders(now = new Date()): Promise<string[]> {
  if (!receiptSettings().sellerName) return []
  const db = getAdminDB()
  const day = now.toISOString().slice(0, 10)
  const due = (await db.execute(sql`
    select b.id, b.code from booking b join invoice i on i.booking_id = b.id and i.status = 'issued'
    where b.on_credit_at is not null and b.status in ('confirmed', 'balance_due', 'paid', 'completed') and b.on_date + coalesce(b.nights, 0) < ${day}::date
      and b.on_date + coalesce(b.nights, 0) >= ${day}::date - 31
      and exists (select 1 from stay_order o where o.booking_id = b.id and o.on_credit and o.status = 'paid')
    order by b.on_date limit 50`)).rows as Array<{ id: string, code: string }>
  const out: string[] = []
  for (const d of due) {
    const placed = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from booking where id = ${d.id}::uuid for update`)
      const [b] = await tx.select().from(booking).where(eq(booking.id, d.id)).limit(1)
      const [open] = await tx.select().from(invoice).where(and(eq(invoice.bookingId, d.id), eq(invoice.status, 'issued'))).limit(1)
      if (!open || !INVOICEABLE.includes(b!.status) || open.content.cancellation) return null
      const content = await contentFor(tx, b!, open.content.po ?? null)
      if (content.totalPesewas <= 0 || (content.totalPesewas === open.totalPesewas && sameLines(content.lines, open.content.lines))) return null
      return placeInvoice(tx, b!, content, open, 'Replaced: it now lists what was ordered during the stay.', null)
    })
    if (!placed) continue
    await auditInvoice(d.code, placed, null)
    out.push(`${d.code}: ${placed.number} with the stay's orders`)
  }
  return out
}

/** Voids an invoice in force, with the reason (3 to 300 characters); a void invoice is kept and still downloads, marked void */
export async function voidInvoice(orgId: string, number: string, reason: string, by: string) {
  const why = reason.trim()
  if (why.length < 3 || why.length > 300) throw new CorporateError(400, 'Say why it is void (3 to 300 characters).')
  const db = getAdminDB()
  const code = await db.transaction(async (tx) => {
    const [i] = await tx.select({ bookingId: invoice.bookingId, status: invoice.status }).from(invoice).where(and(eq(invoice.number, number), eq(invoice.organizationId, orgId))).limit(1)
    if (!i) throw new CorporateError(404, 'Invoice not found')
    // The booking's lock, as issuing takes it, so a void and a new invoice never cross
    const [b] = (await tx.execute(sql`select code from booking where id = ${i.bookingId}::uuid for update`)).rows as Array<{ code: string }>
    const [done] = await tx.update(invoice).set({ status: 'void', voidedAt: new Date(), voidedBy: by, voidReason: why })
      .where(and(eq(invoice.number, number), eq(invoice.status, 'issued'))).returning({ id: invoice.id })
    if (!done) throw new CorporateError(409, 'This invoice is already void.')
    return b!.code
  })
  await logAuditEvent({ userId: by, category: 'booking', action: 'invoice.voided', targetType: 'booking', targetId: code, details: JSON.stringify({ invoice: number, reason: why }) })
  return { number, status: 'void' as const }
}

/**
 * What counts as paid on an invoice, as checkout counts it (#918, D391): what
 * was paid for the trip, a goodwill given back since included, never an order
 * from the flat (#66); with `payer`, that payer's payments towards their share
 * (a company's, #614, D253); on credit what is in by Paystack and by bank
 * after every refund, sent or on its way, as its pay link asks for it (D342).
 */
async function received(bookingId: string, payer: number | null = null) {
  const db = getAdminDB()
  const [b] = await db.select({ at: booking.onCreditAt, inStay: booking.inStayPesewas, status: booking.status }).from(booking).where(eq(booking.id, bookingId)).limit(1)
  // Orders the guest paid for themselves aren't on the company's invoice, nor in its total
  if (b?.at && payer == null) return await receivedFor(db, bookingId) - b.inStay
  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, bookingId)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId))
  ])
  // Once it has ended nothing is asked for: what is still in, after every refund
  if (payer == null && b && ENDED.includes(b.status)) {
    const trip = tripMoney(payments, refunds)
    return bookingMoney(trip.payments, trip.refunds).netPesewas
  }
  if (payer == null) return paidForTrip(payments, refunds, await changesGaveBack(db, bookingId))
  const [p] = await db.select({ id: bookingPayer.id }).from(bookingPayer).where(and(eq(bookingPayer.bookingId, bookingId), eq(bookingPayer.number, payer))).limit(1)
  const trip = tripMoney(payments, [...refunds, ...await changesOwedBack(db, bookingId)])
  return p ? paidBy(ownedAmounts(trip.payments, trip.refunds), p.id) : 0
}

/** A booking's invoices for staff, newest first, with where the one in force stands */
export async function invoicesOf(bookingId: string) {
  const rows = await getAdminDB().select({ number: invoice.number, status: invoice.status, totalPesewas: invoice.totalPesewas, issuedAt: invoice.issuedAt, voidReason: invoice.voidReason, replacedBy: invoice.replacedBy, lastSentAt: invoice.lastSentAt, sentCount: invoice.sentCount, po: sql<string | null>`${invoice.content}->>'po'`, sharePayer: sql<number | null>`(${invoice.content}->'share'->>'payer')::int`, cancellation: sql<boolean>`coalesce((${invoice.content}->>'cancellation')::boolean, false)` })
    .from(invoice).where(eq(invoice.bookingId, bookingId)).orderBy(desc(invoice.issuedAt), desc(invoice.seq))
  const inForce = rows.find(r => r.status === 'issued')
  const got = inForce ? await received(bookingId, inForce.sharePayer ?? null) : 0
  const [b] = await getAdminDB().select({ status: booking.status, code: booking.code, totalPesewas: sql<number | null>`${booking.totalPesewas} - ${booking.inStayPesewas}`.mapWith(v => v == null ? null : Number(v)), cancelChargePesewas: booking.cancelChargePesewas }).from(booking).where(eq(booking.id, bookingId)).limit(1)
  const nowShare = inForce?.sharePayer != null ? await shareNow(bookingId, inForce.sharePayer) : null
  // What the last email of each invoice did (#584, D255): sent, or held in the outbox
  const lastResult = new Map<string, string>()
  if (rows.some(r => r.lastSentAt) && b) {
    const sends = (await getAdminDB().execute(sql`select details from audit_log where action = 'invoice.sent' and target_type = 'booking' and target_id = ${b.code} order by created_at desc limit 50`)).rows as Array<{ details: string | null }>
    for (const x of sends) {
      try {
        const d = JSON.parse(x.details ?? '{}') as { invoice?: string, result?: string }
        if (d.invoice && !lastResult.has(d.invoice) && (d.result === 'sent' || d.result === 'held')) lastResult.set(d.invoice, d.result)
      }
      catch { /* not ours */ }
    }
  }
  return rows.map(({ sharePayer, ...r }) => {
    // The company's share changed since (an organiser covered or dropped one, D178): issue it again (#614, D253)
    const outOfDate = r.status === 'issued' && sharePayer != null && nowShare != null && nowShare !== r.totalPesewas
    // An invoice for the whole booking whose total moved since (a new quote, a move): it can't be emailed as it is
    const staleTotal = r.status === 'issued' && sharePayer == null && b?.totalPesewas != null && (r.cancellation ? b.cancelChargePesewas : b.totalPesewas) !== r.totalPesewas
    return { ...r, lastSendResult: lastResult.get(r.number) ?? null, emailable: r.status === 'issued' && !outOfDate && !staleTotal, share: sharePayer != null, outOfDate, sharePesewas: outOfDate ? nowShare : null, paid: outOfDate ? { state: got > 0 ? 'part' as const : 'unpaid' as const, leftPesewas: Math.max(0, nowShare! - Math.max(0, got)) } : invoicePaid(r.status, r.totalPesewas, got, !!b && ENDED.includes(b.status) && !r.cancellation) }
  })
}

/** A payer's share as it is now, for an invoice of a company's share (#614, D253) */
async function shareNow(bookingId: string, payer: number): Promise<number | null> {
  const [p] = await getAdminDB().select({ sharePesewas: bookingPayer.sharePesewas }).from(bookingPayer).where(and(eq(bookingPayer.bookingId, bookingId), eq(bookingPayer.number, payer))).limit(1)
  return p?.sharePesewas ?? null
}

/** The number of the booking's invoice in force, for the guest's page, or null */
export async function issuedInvoiceNumber(bookingId: string): Promise<string | null> {
  const [r] = await getAdminDB().select({ number: invoice.number }).from(invoice).where(and(eq(invoice.bookingId, bookingId), eq(invoice.status, 'issued'))).limit(1)
  return r?.number ?? null
}

/** One invoice as PDF lines: the host's (staff) by number, or a booking's own (the guest's link, the invoice in force) */
export async function invoiceDocument(where: { orgId: string, number: string } | { bookingId: string }, origin: string | null = null) {
  const db = getAdminDB()
  const [i] = await db.select().from(invoice).where('number' in where ? and(eq(invoice.number, where.number), eq(invoice.organizationId, where.orgId)) : and(eq(invoice.bookingId, where.bookingId), eq(invoice.status, 'issued'))).orderBy(desc(invoice.issuedAt)).limit(1)
  if (!i) throw new CorporateError(404, 'Invoice not found')
  const got = await received(i.bookingId, i.content.share?.payer ?? null)
  const [b] = await db.select({ code: booking.code, onDate: booking.onDate, status: booking.status, creditDueOn: booking.creditDueOn, onCreditAt: booking.onCreditAt }).from(booking).where(eq(booking.id, i.bookingId)).limit(1)
  // A cancellation charge is still owed on a booking that has ended (#632, D287)
  const ended = !!b && ENDED.includes(b.status) && !i.content.cancellation
  // A company's share that changed since this was issued (#614, D253): never "paid in full" on the old amount
  const nowShare = i.status === 'issued' && i.content.share ? await shareNow(i.bookingId, i.content.share.payer) : null
  const stale = nowShare != null && nowShare !== i.totalPesewas
  const paid = stale ? { state: got > 0 ? 'part' as const : 'unpaid' as const, leftPesewas: Math.max(0, nowShare - Math.max(0, got)) } : invoicePaid(i.status, i.totalPesewas, got, ended)
  const link = origin && b && !ended ? `${origin}/booking/${b.code}?token=${encodeURIComponent(bookingToken(i.bookingId, linkDay(b), await linkKeep()))}` : null
  return {
    number: i.number,
    status: i.status,
    lines: invoiceLines({ number: i.number, issuedOn: i.issuedAt.toISOString().slice(0, 10), status: i.status, voidReason: i.voidReason, replacedBy: i.replacedBy, content: i.content }, { ...paid, receivedPesewas: Math.max(0, got), outOfDate: stale ? nowShare : null, creditDueOn: b?.onCreditAt ? b.creditDueOn : null }, link, ended),
    footer: `${i.content.seller.name} - invoice ${i.number}`,
    /** For the email that carries it (#584, D255) */
    leftPesewas: paid.leftPesewas,
    link,
    dueOn: b?.onCreditAt ? b.creditDueOn : null
  }
}

/**
 * Emails the invoice in force to the company's billing email (#584, D255),
 * with the PDF attached (the owner's copy, pay link from NUXT_APP_URL, D101),
 * through the outbox (D88): held unless messages are live or the address is
 * allowed. Claimed first under the invoice's row lock (at most once every 10
 * minutes), so two taps send once; a send that doesn't go, or an invoice
 * voided in between, gives the claim back. An invoice that no longer says
 * what the booking (or the company's share) does is refused: issue it again.
 * Audited with the number and the result, never the address.
 */
export async function sendInvoice(orgId: string, number: string, by: string) {
  const s = receiptSettings()
  const db = getAdminDB()
  const claim = await db.transaction(async (tx) => {
    const [i] = (await tx.execute(sql`select i.id, i.status, i.last_sent_at, i.sent_count, i.total_pesewas, i.content, b.id as booking_id, b.status as booking_status, b.code, b.total_pesewas as booking_total, b.cancel_charge_pesewas as charge, a.billing_email
      from invoice i join booking b on b.id = i.booking_id join corporate_account a on a.id = i.account_id
      where i.number = ${number} and i.organization_id = ${orgId}::uuid for update of i`)).rows as Array<{ id: string, status: string, last_sent_at: Date | string | null, sent_count: number, total_pesewas: number, content: InvoiceContent, booking_id: string, booking_status: string, code: string, booking_total: number | null, charge: number | null, billing_email: string | null }>
    if (!i) throw new CorporateError(404, 'Invoice not found')
    if (s.missing.length) throw new CorporateError(409, `Email isn't set up here (${s.missing.join(', ')}), so the invoice can't be sent.`)
    if (i.status !== 'issued') throw new CorporateError(409, 'This invoice is void: send the one in force.')
    if (ENDED.includes(i.booking_status) && !i.content.cancellation) throw new CorporateError(409, `This booking is ${i.booking_status}; there is nothing to send.`)
    // What it bills must still be what is owed: the booking's total, or the company's share as it is now (D253)
    const now = i.content.share ? await shareNow(i.booking_id, i.content.share.payer) : owedInAll({ status: i.booking_status, totalPesewas: i.booking_total, cancelChargePesewas: i.charge == null ? null : Number(i.charge) })
    if (now != null && now !== Number(i.total_pesewas)) throw new CorporateError(409, `${number} says ${cedis(Number(i.total_pesewas))}, but ${i.content.share ? 'the company\'s share' : 'the booking'} is now ${cedis(now)}. Issue it again first, then email the new one.`)
    if (!i.billing_email) throw new CorporateError(409, `${i.content.buyer.name} has no billing email. Add it on the company's page first.`)
    const last = i.last_sent_at ? new Date(i.last_sent_at) : null
    if (last && Date.now() - last.getTime() < INVOICE_RESEND_MINUTES * 60_000) {
      const ago = Math.max(1, Math.round((Date.now() - last.getTime()) / 60_000))
      throw new CorporateError(409, `It was emailed (or held in the outbox) ${ago === 1 ? 'a minute' : `${ago} minutes`} ago. Wait ${INVOICE_RESEND_MINUTES} minutes between sends.`)
    }
    await tx.execute(sql`update invoice set last_sent_at = now(), sent_count = sent_count + 1 where id = ${i.id}::uuid`)
    return { id: i.id, to: i.billing_email, count: Number(i.sent_count) + 1, last, code: i.code, content: i.content }
  })
  const giveBack = () => db.execute(sql`update invoice set last_sent_at = ${claim.last ? claim.last.toISOString() : null}::timestamptz, sent_count = greatest(0, sent_count - 1) where id = ${claim.id}::uuid`)
  let result: 'sent' | 'held' | 'failed' | 'not_configured' | 'void'
  let status: string = 'failure'
  try {
    const doc = await invoiceDocument({ orgId, number }, s.base)
    // Voided or replaced between the claim and now: never email a VOID PDF
    if (doc.status !== 'issued') result = 'void'
    else {
      const c = claim.content
      const mail = invoiceEmail({ number, company: c.buyer.name, seller: c.seller.name, brand: s.brand, code: claim.code, occasion: c.booking.occasion, date: ghanaDate(c.booking.date), totalPesewas: c.totalPesewas, leftPesewas: doc.leftPesewas, dueOn: doc.dueOn ? ghanaDate(doc.dueOn) : null, link: doc.link, cancellation: !!c.cancellation })
      const pdf = textPdf({ title: `Invoice ${number}`, lines: doc.lines, footer: doc.footer })
      const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to: claim.to, subject: mail.subject, text: mail.text, attachments: [{ filename: `Invoice ${number}.pdf`, content: pdf }] }, { idempotencyKey: `invoice-${number}-${claim.count}` })
      status = sendStatus(res)
      result = res.error ? ((res.error as { name?: string }).name === 'missing_api_key' ? 'not_configured' : 'failed') : status === 'held' ? 'held' : 'sent'
    }
  }
  catch {
    result = 'failed'
  }
  // One that didn't go gives the claim back, so staff can try again at once
  if (result !== 'sent' && result !== 'held') await giveBack()
  await logAuditEvent({ userId: by, category: 'booking', action: 'invoice.sent', targetType: 'booking', targetId: claim.code, status, details: JSON.stringify({ invoice: number, result }) })
  if (result === 'void') throw new CorporateError(409, `${number} was voided a moment ago, so it wasn't sent. Email the one in force.`)
  if (result === 'not_configured') throw new CorporateError(409, 'Email isn\'t set up here (NUXT_RESEND_API_KEY), so the invoice wasn\'t sent.')
  if (result === 'failed') throw new CorporateError(502, 'The email didn\'t go. Try again, or download the PDF and send it yourself.', { result })
  return { result }
}
