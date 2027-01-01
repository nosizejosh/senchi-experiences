import { randomBytes } from 'node:crypto'
import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { affiliate, affiliateEarning, booking, giftCard, organization, payout, promoCode, settingChange } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { affiliateShare, afterRefund, countedOf, marginOfKept, taxesLessCardPart, cardTerms, giftCardCode, offerProblem, referralCode, showReferralCode, type CodeSettings, type OfferInput, type PartRefund, type ShareKind } from '../../shared/utils/codes'
import { getCodeSettings } from './codeSettings'
import { bookingTaxTerms } from './bookingTaxes'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { taxBreakdown, withholdingOn } from '../../../catalogue/shared/utils/tax'
import { lockCard, moveBalance } from './giftCardLedger'
import { ghanaToday } from '../../shared/utils/cancel'
import { sendCard } from './giftCards'
import { BookingError } from './submitBooking'
import { payeeYear } from './payeeYear'
import { rewithholdAffiliate, rewithholdPartner } from './payoutList'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { feeRate, PAYSTACK_RULES } from '../../shared/utils/termsFeesRules'
import { ORGANISER_RULES } from '../../../organisers/shared/utils/organiserRules'
import { earningRowOf } from '../../../organisers/server/utils/organiserShare'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** Bookings whose trip happened: paid, and every day of it is behind us (Ghana's date) */
export const TRIP_DONE = sql`b.status in ('paid', 'completed') and (select max(l.on_date) from booking_line l where l.booking_id = b.id) < current_date`
/** Successful payments of a booking, not one held for a refund (D268), less refunds paid out or on their way, both by what was owed, so what was added to a small refund (#981, D390) is never taken off (#791, D342) */
const netOf = (which: SQL) => sql`((select coalesce(sum(p.amount_pesewas), 0) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null and ${which})
  - (select coalesce(sum(r.amount_pesewas), 0) from payment_refund r join payment p on p.id = r.payment_id where r.booking_id = b.id and r.status in ('processed', 'pending') and p.refund_held_at is null and ${which}))`
/** The same before any refund */
const cameIn = (which: SQL) => sql`(select coalesce(sum(p.amount_pesewas), 0) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null and ${which})`
/** In-stay orders on a company's credit are in the booking's total (#723, D336): one bill, paid together */
const CREDIT_ORDERS = sql`(case when b.on_credit_at is null then 0 else greatest(0, (select coalesce(sum(l.amount_pesewas), 0) from booking_line l where l.booking_id = b.id and l.stay_order_id is not null and l.status = 'accepted') - b.in_stay_pesewas) end)`
/**
 * What came in for the trip itself and stays (#845, D367): never an in-stay
 * order's money (D310), so a trip refunded in full beside an order that was
 * kept earns nothing. A company's bank transfers count (D254).
 */
export const TRIP_KEPT = sql`(${netOf(sql`p.stay_order_id is null`)}
  + (select coalesce(sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end), 0) from bank_transfer t where t.booking_id = b.id and t.status = 'received')
  - ${CREDIT_ORDERS})`
/** What the trip itself costs */
const TRIP_TOTAL = sql`(coalesce(b.total_pesewas, 0) - b.in_stay_pesewas - ${CREDIT_ORDERS})`
/** A refund still on its way: what stays isn't known until Paystack says it was paid back or failed, so what is worked out only once waits for it (D342) */
export const REFUND_ON_ITS_WAY = sql`exists (select 1 from payment_refund r where r.booking_id = b.id and r.status = 'pending')`
/** A refund that failed or didn't start, which a person hasn't dealt with yet: the guest is still owed it, and a retry may send it (D342) */
export const REFUND_STILL_OWED = sql`exists (select 1 from money_attention a where a.booking_code = b.code and a.status = 'open' and a.kind in ('refund_failed', 'refund_not_started'))`
/** A trip that is done, and all of it went back: it earns nothing, ever */
export const KEPT_NOTHING = sql`(${TRIP_DONE} and not ${REFUND_ON_ITS_WAY} and not ${REFUND_STILL_OWED} and ${TRIP_KEPT} <= 0)`

// ---------------------------------------------------------------------------
// At submit (submitBooking): who may use a code, and the terms a booking copies
// ---------------------------------------------------------------------------

/**
 * Why a friend's code can't come off this booking, or null (D171): it isn't
 * on the owner's own phone or email, and it is for the guest's first booking
 * (no earlier booking on that phone or email with a payment that went in).
 */
export async function referralRefusal(tx: Pick<Tx, 'execute'>, ownerBookingId: string | null, contact: { phone: string | null, email: string | null }): Promise<string | null> {
  if (ownerBookingId) {
    const [o] = (await tx.execute(sql`select contact_phone, contact_email from booking where id = ${ownerBookingId}::uuid`)).rows as Array<{ contact_phone: string | null, contact_email: string | null }>
    if (o && ((contact.phone && o.contact_phone === contact.phone) || (contact.email && o.contact_email?.toLowerCase() === contact.email))) {
      return 'That\'s your own code: it\'s for friends you send it to.'
    }
  }
  // Not a first booking: one with money in, or one still live that already took a friend's code (two held at once)
  const before = (await tx.execute(sql`
    select 1 from booking b where ((${contact.phone}::text is not null and b.contact_phone = ${contact.phone}) or (${contact.email}::text is not null and lower(b.contact_email) = ${contact.email}))
      and (exists (select 1 from payment p where p.booking_id = b.id and p.status = 'success')
        or (b.code_terms->>'kind' = 'referral' and (b.status in ('quoted', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed') or (b.status = 'awaiting_payment' and b.hold_expires_at > now()))))
    limit 1`)).rows
  return before.length ? 'A friend\'s code is for a first booking with us.' : null
}

/** The affiliate a link belongs to, when links are on, the affiliate is active and the click is inside the window; a tour organiser's page is one, by its own switch (#992, D429) */
export async function linkedAffiliate(ref: { slug: string, days: number }, settings: CodeSettings): Promise<string | null> {
  if (ref.days >= settings.affiliate.linkDays) return null
  const [row] = await getAdminDB().select({ id: affiliate.id, organiserId: affiliate.organiserId }).from(affiliate).where(and(eq(affiliate.slug, ref.slug), eq(affiliate.active, true))).limit(1)
  if (row?.organiserId) return await earningRowOf(row.organiserId)
  return settings.affiliate.enabled ? row?.id ?? null : null
}

/** The affiliate terms a booking copies at submit (D171): their own share, or the setting's */
export async function affiliateTerms(tx: Pick<Tx, 'select'>, affiliateId: string, settings: CodeSettings) {
  const [a] = await tx.select({ shareKind: affiliate.shareKind, shareValue: affiliate.shareValue, organiserId: affiliate.organiserId }).from(affiliate).where(eq(affiliate.id, affiliateId)).limit(1)
  const own = a?.shareKind && a.shareValue != null
  // A tour organiser's general share is its own setting (#992, D429)
  const general = a?.organiserId ? { shareKind: 'margin_percent', shareValue: (await rulesNow(ORGANISER_RULES)).shareBp } : settings.affiliate
  return {
    kind: 'affiliate',
    affiliateId,
    shareKind: (own ? a!.shareKind : general.shareKind) as ShareKind,
    shareValue: own ? a!.shareValue! : general.shareValue,
    // An organiser's agreement says theirs falls with what was kept, whatever affiliates' does
    partRefund: a?.organiserId ? 'in_proportion' as const : settings.affiliate.partRefund
  }
}

// ---------------------------------------------------------------------------
// Referral codes (D171)
// ---------------------------------------------------------------------------

/** The referral code a booking's guest owns (by their phone or email), with what it gives, or null */
export async function referralFor(bookingId: string) {
  const { settings } = await getCodeSettings()
  if (!settings.referral.enabled) return null
  const rows = (await getAdminDB().execute(sql`
    select c.code from promo_code c join booking o on o.id = c.owner_booking_id, booking b
    where b.id = ${bookingId}::uuid and c.kind = 'referral' and c.active
      and ((b.contact_phone is not null and o.contact_phone = b.contact_phone) or (b.contact_email is not null and lower(o.contact_email) = lower(b.contact_email)))
    limit 1`)).rows as Array<{ code: string }>
  if (!rows[0]) return null
  const r = settings.referral
  return { code: showReferralCode(rows[0].code), friendOffPesewas: r.friendOffPesewas, friendMinPesewas: r.friendMinPesewas, rewardPesewas: r.referrerRewardPesewas, /** A part refund of the friend's trip makes the card smaller (#845, D367) */ rewardFalls: r.partRefund === 'in_proportion' }
}

/**
 * Gives a code to each guest who has earned one and has none (D171): after
 * their first completed trip, or their first paid booking (the setting). One
 * code per phone or email; the code is shown on their booking page, never
 * sent, so nothing goes out to anyone here.
 */
async function issueReferralCodes(s: CodeSettings) {
  if (!s.referral.enabled) return 0
  const db = getAdminDB()
  const earned = s.referral.codeAfter === 'paid_booking' ? sql`b.status in ('paid', 'completed')` : TRIP_DONE
  const rows = (await db.execute(sql`
    select distinct on (coalesce(b.contact_phone, lower(b.contact_email))) b.id, b.contact_name
    from booking b
    where ${earned} and (b.contact_phone is not null or b.contact_email is not null) and ${TRIP_KEPT} > 0
      and not exists (select 1 from promo_code c join booking o on o.id = c.owner_booking_id
        where c.kind = 'referral' and ((b.contact_phone is not null and o.contact_phone = b.contact_phone) or (b.contact_email is not null and lower(o.contact_email) = lower(b.contact_email))))
    order by coalesce(b.contact_phone, lower(b.contact_email)), b.created_at
    limit 200`)).rows as Array<{ id: string, contact_name: string }>
  let made = 0
  for (const r of rows) {
    for (let i = 0; i < 5; i++) {
      const code = referralCode(r.contact_name.split(/\s+/)[0] ?? '', randomBytes(4))
      const [row] = await db.insert(promoCode).values({ code, label: 'A friend\'s code', amounts: {}, maxUses: 0, kind: 'referral', ownerBookingId: r.id })
        .onConflictDoNothing({ target: promoCode.code }).returning({ id: promoCode.id })
      if (row) {
        made++
        await trace({ action: 'referral.code_issued', subject: { type: 'booking', id: r.id } })
        break
      }
    }
  }
  return made
}

/**
 * The referrer's gift card once a friend's trip is completed (D171), never
 * before, under the terms the friend's booking copied, within the yearly
 * cap. A trip refunded in full earns nothing, and one refunded in part a
 * smaller card (#845, D367). Each friend's booking is settled once
 * (`referral_settled_at`), whatever the outcome, so one with a refund still
 * on its way, or that failed and is still owed, waits (D342).
 */
async function rewardReferrers(s: CodeSettings) {
  const db = getAdminDB()
  const due = (await db.execute(sql`
    select b.id, b.code, b.status, b.code_terms, ${TRIP_KEPT}::int as kept, ${TRIP_TOTAL}::int as total from booking b
    where b.code_terms->>'kind' = 'referral' and b.referral_settled_at is null and (b.status in ('cancelled', 'refunded', 'expired') or (${TRIP_DONE} and not ${REFUND_STILL_OWED} and not ${REFUND_ON_ITS_WAY}))
    limit 200`)).rows as Array<{ id: string, code: string, status: string, code_terms: { code: string, ownerBookingId: string, referrerRewardPesewas: number, referrerCapPerYear: number, partRefund?: PartRefund }, kept: number, total: number }>
  let given = 0
  for (const d of due) {
    const t = d.code_terms
    const result = await db.transaction(async (tx) => {
      const [claimed] = await tx.update(booking).set({ referralSettledAt: new Date() }).where(and(eq(booking.id, d.id), sql`${booking.referralSettledAt} is null`)).returning({ id: booking.id })
      if (!claimed) return 'already settled'
      // Only a trip that happened earns (D171): a cancelled, expired or refunded booking settles with nothing
      if (!['paid', 'completed'].includes(d.status)) return 'the trip didn\'t happen: nothing earned'
      if (d.kept <= 0) return 'refunded or not paid: nothing earned'
      if (!t.referrerRewardPesewas) return 'no reward set'
      // Under the terms the friend's booking copied; one made before there was a choice falls in proportion
      const amountPesewas = afterRefund(t.referrerRewardPesewas, { keptPesewas: Number(d.kept), totalPesewas: Number(d.total) }, t.partRefund ?? 'in_proportion')
      if (amountPesewas <= 0) return 'almost all refunded: nothing earned'
      const [owner] = (await tx.execute(sql`select contact_phone, contact_email, contact_name from booking where id = ${t.ownerBookingId}::uuid`)).rows as Array<{ contact_phone: string | null, contact_email: string | null, contact_name: string }>
      const sendTo = owner?.contact_email?.toLowerCase() ?? owner?.contact_phone ?? null
      if (!sendTo) return 'the referrer has no contact'
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`referral:${t.code}`}))`)
      const [{ n }] = (await tx.execute(sql`select count(*)::int as n from gift_card where referral_code = ${t.code} and source = 'referral' and created_at > now() - interval '365 days'`)).rows as [{ n: number }]
      if (n >= t.referrerCapPerYear) return 'the yearly cap is reached'
      const cardId = await issueRewardCard(tx, s, { amountPesewas, sendTo, recipientName: owner!.contact_name.split(/\s+/)[0] ?? '', note: 'Thank you for sending a friend our way.', referralCode: t.code, bookingCode: d.code, reason: 'referral reward' })
      return { cardId, amountPesewas }
    })
    if (typeof result === 'object') {
      given++
      await trace({ action: 'referral.rewarded', subject: { type: 'booking', id: d.code }, facts: { amountPesewas: result.amountPesewas, ...(result.amountPesewas < t.referrerRewardPesewas ? { keptPesewas: Number(d.kept), ofPesewas: Number(d.total) } : {}) } })
      await sendCard(result.cardId)
    }
    else if (result !== 'already settled') {
      await trace({ action: 'referral.not_rewarded', subject: { type: 'booking', id: d.code }, facts: { why: result } })
    }
  }
  return given
}

/**
 * A card nobody paid for: a referrer's reward (D171), or a spotter's for a tip
 * (#1110, D508), which has no referral code. Under the card terms of the day,
 * and never paid back in cash. The caller has decided that it is earned, once;
 * `sendCard()` sends it after the transaction.
 */
export async function issueRewardCard(tx: Tx, s: CodeSettings, o: { amountPesewas: number, /** Null when no text can reach them: they have its page's link another way */ sendTo: string | null, recipientName: string | null, note: string, referralCode: string | null, bookingCode?: string, reason: string }): Promise<string> {
  const terms = cardTerms(ghanaToday(), { ...s.giftCards, refundDays: 0 })
  const [card] = await tx.insert(giftCard).values({
    source: 'referral',
    amountPesewas: o.amountPesewas,
    balancePesewas: 0,
    validUntil: terms.validUntil,
    refundUntil: null,
    extendDays: terms.extendDays,
    hostIds: terms.hostIds,
    recipientName: o.recipientName?.slice(0, 60) || null,
    fromName: siteBrand().name.slice(0, 60),
    note: o.note,
    sendTo: o.sendTo,
    referralCode: o.referralCode
  }).returning()
  const code = await freshCardCode(tx)
  const locked = (await lockCard(tx, { id: card!.id }))!
  await moveBalance(tx, locked, { kind: 'issue', amountPesewas: o.amountPesewas, bookingCode: o.bookingCode, reason: o.reason, set: { code, codeLast4: code.slice(-4), status: 'active', issuedAt: new Date() } })
  return card!.id
}

async function freshCardCode(tx: Tx) {
  for (let i = 0; i < 5; i++) {
    const code = giftCardCode(randomBytes(12))
    const [taken] = await tx.select({ id: giftCard.id }).from(giftCard).where(eq(giftCard.code, code)).limit(1)
    if (!taken) return code
  }
  throw new Error('Could not make a unique gift card code')
}

// ---------------------------------------------------------------------------
// Affiliates (D171)
// ---------------------------------------------------------------------------

interface AffiliateTerms { shareKind: ShareKind, shareValue: number, partRefund?: PartRefund }
/** The trip's own payments, and its in-stay orders' (D310) */
const TRIP = sql`p.stay_order_id is null`
const ORDERS = sql`p.stay_order_id is not null`
/** A gift card taxed when it was sold (#568, D215) */
const TAXED_CARD = sql`exists (select 1 from gift_card g where g.id = p.gift_card_id and g.tax_breakdown is not null)`

/** Each completed affiliate booking that kept money for its trip earns its share once, under the terms it copied, less for a part refund (#845, D367), and not while a refund of it is on its way or still owed (D342) */
async function recordAffiliateEarnings() {
  const db = getAdminDB()
  const due = (await db.execute(sql`
    select b.id, b.code, b.affiliate_id, b.code_terms, b.tax_terms, b.discount_pesewas, (select max(l.on_date) from booking_line l where l.booking_id = b.id)::text as on_date,
      -- The trip's own money and its in-stay orders', apart (#845, D367); of each, what came by Paystack, before and after refunds
      ${TRIP_KEPT}::int as kept, ${TRIP_TOTAL}::int as total, ${netOf(ORDERS)}::int as orders_kept, b.in_stay_pesewas as orders_total,
      ${cameIn(sql`${TRIP} and p.method = 'paystack'`)}::int as trip_paystack_in, ${netOf(sql`${TRIP} and p.method = 'paystack'`)}::int as trip_paystack,
      ${cameIn(sql`${ORDERS} and p.method = 'paystack'`)}::int as orders_paystack_in, ${netOf(sql`${ORDERS} and p.method = 'paystack'`)}::int as orders_paystack,
      -- Paid by gift cards taxed at their sale (#568, D215): those taxes were charged at the sale
      ${cameIn(sql`${TRIP} and ${TAXED_CARD}`)}::int as trip_taxed_in, ${netOf(sql`${TRIP} and ${TAXED_CARD}`)}::int as trip_taxed,
      ${cameIn(sql`${ORDERS} and ${TAXED_CARD}`)}::int as orders_taxed_in, ${netOf(sql`${ORDERS} and ${TAXED_CARD}`)}::int as orders_taxed
    from booking b
    where b.affiliate_id is not null and ${TRIP_DONE} and not ${REFUND_ON_ITS_WAY} and not ${REFUND_STILL_OWED}
      and not exists (select 1 from affiliate_earning e where e.booking_id = b.id)
    limit 200`)).rows as Array<{ id: string, code: string, affiliate_id: string, code_terms: ({ kind: string, affiliate?: AffiliateTerms } & Partial<AffiliateTerms>) | null, discount_pesewas: number, tax_terms: unknown, on_date: string, kept: number, total: number, orders_kept: number, orders_total: number } & Record<`${'trip' | 'orders'}_${'paystack' | 'taxed'}${'' | '_in'}`, number>>
  let made = 0
  for (const d of due) {
    // The affiliate's terms: the booking's own, or nested under a friend's code on the same booking
    const terms = d.code_terms?.kind === 'affiliate' ? d.code_terms : d.code_terms?.affiliate
    if (d.kept <= 0 || !terms?.shareKind || terms.shareValue == null) continue
    const trip = { keptPesewas: Number(d.kept), totalPesewas: Number(d.total) }
    const inStay = { keptPesewas: Number(d.orders_kept), totalPesewas: Number(d.orders_total) }
    // One made before there was a choice falls in proportion
    const rule = terms.partRefund ?? 'in_proportion'
    const lines = (await db.execute(sql`select l.amount_pesewas, l.units, l.unit_net_pesewas, l.net_pesewas, l.status, l.stay_order_id is not null as in_stay, p.kind from booking_line l left join product p on p.id = l.product_id where l.booking_id = ${d.id}::uuid order by l.created_at, l.id`)).rows as Array<{ amount_pesewas: number | null, units: number | null, unit_net_pesewas: number | null, net_pesewas: number | null, status: string, in_stay: boolean, kind: string | null }>
    // The taxes in each stop's own price, under the booking's terms (#549, D215): they are never ours to keep
    const taxTerms = bookingTaxTerms(d.tax_terms)
    // Shared out the way the booking's own taxes were: money off first, then each stop by its kind
    const live = lines.map(l => ({ kind: l.kind, amountPesewas: ['cancelled', 'declined'].includes(l.status) ? null : l.amount_pesewas }))
    const split = taxBreakdown(live, d.discount_pesewas, taxTerms).lines
    // Less the part paid by gift cards taxed at their sale (#568): those taxes were charged when the card was sold.
    // Of the trip, their part of its price; of the in-stay orders, their part of theirs
    const taxOf = lines.map((_, i) => split.find(x => x.index === i)?.taxes.reduce((n, t) => n + t.amountPesewas, 0) ?? 0)
    const ofTrip = taxesLessCardPart(taxOf, countedOf(trip, { inPesewas: Number(d.trip_taxed_in), staysPesewas: Number(d.trip_taxed) }), trip.totalPesewas)
    const ofOrders = taxesLessCardPart(taxOf, countedOf(inStay, { inPesewas: Number(d.orders_taxed_in), staysPesewas: Number(d.orders_taxed) }), inStay.totalPesewas)
    const parts = marginOfKept(lines.map((l, i) => ({ amountPesewas: l.amount_pesewas, units: l.units, unitNetPesewas: l.unit_net_pesewas, netPesewas: l.net_pesewas, status: l.status, inStay: l.in_stay, taxPesewas: (l.in_stay ? ofOrders : ofTrip)[i] })), d.discount_pesewas,
      { ...trip, paystackPesewas: countedOf(trip, { inPesewas: Number(d.trip_paystack_in), staysPesewas: Number(d.trip_paystack) }) },
      { ...inStay, paystackPesewas: countedOf(inStay, { inPesewas: Number(d.orders_paystack_in), staysPesewas: Number(d.orders_paystack) }) },
      rule, feeRate(await rulesNow(PAYSTACK_RULES)))
    const margin = parts.marginPesewas
    // A share of margin follows it down; a fixed amount falls by itself
    const share = affiliateShare(margin, { kind: terms.shareKind, value: terms.shareValue })
    const amount = terms.shareKind === 'fixed' ? afterRefund(share, trip, rule) : share
    const [row] = await db.insert(affiliateEarning).values({ affiliateId: d.affiliate_id, bookingId: d.id, bookingCode: d.code, onDate: d.on_date, marginPesewas: margin, marginParts: parts, amountPesewas: amount })
      .onConflictDoNothing({ target: affiliateEarning.bookingId }).returning({ id: affiliateEarning.id })
    if (row) {
      made++
      await trace({ action: 'affiliate.earned', subject: { type: 'booking', id: d.code }, facts: { marginPesewas: margin, amountPesewas: amount } })
    }
  }
  return made
}

/** The hourly job (`codes.daily`): referral codes, referral rewards, affiliate earnings. Safe to run twice */
export async function runCodeJobs() {
  const { settings } = await getCodeSettings()
  const codes = await issueReferralCodes(settings)
  const rewards = await rewardReferrers(settings)
  const earnings = await recordAffiliateEarnings()
  return `${codes} referral codes, ${rewards} rewards, ${earnings} affiliate earnings`
}

// ---------------------------------------------------------------------------
// Back office (sys-admins; changes need two-step sign-in, D171)
// ---------------------------------------------------------------------------

export async function listReferralCodes(limit = 200) {
  const rows = (await getAdminDB().execute(sql`
    select c.code, c.active, c.created_at, split_part(o.contact_name, ' ', 1) as first_name,
      (select count(*)::int from booking f where f.promo_code = c.code and f.status not in ('expired', 'requested')) as bookings,
      (select count(*)::int from gift_card g where g.referral_code = c.code and g.source = 'referral') as rewards,
      (select coalesce(sum(g.amount_pesewas), 0)::int from gift_card g where g.referral_code = c.code and g.source = 'referral') as rewarded
    from promo_code c left join booking o on o.id = c.owner_booking_id
    where c.kind = 'referral' order by c.created_at desc limit ${limit}`)).rows as Array<{ code: string, active: boolean, created_at: Date | string, first_name: string | null, bookings: number, rewards: number, rewarded: number }>
  return rows.map(r => ({ code: showReferralCode(r.code), active: r.active, since: new Date(r.created_at).toISOString(), firstName: r.first_name, bookings: r.bookings, rewards: r.rewards, rewardedPesewas: r.rewarded }))
}

/** What `leaveShare()` renames a removed organiser's row to (#992, D459) */
export const goneRow = (slug: string) => slug.startsWith('gone-')

/** An affiliate, not a scout's row (#1107): by what it was paid, so it stays one once the person is deleted */
export const notAScout = sql`${affiliate.scoutId} is null and not exists (select 1 from scout_pay_line sp where sp.affiliate_id = affiliate.id)`

export async function listAffiliates() {
  const db = getAdminDB()
  // A scout's row is System → Scouts' pay's (#1107, D503)
  const rows = await db.select().from(affiliate).where(notAScout).orderBy(affiliate.name)
  const sums = (await db.execute(sql`
    select affiliate_id, count(*)::int as bookings,
      coalesce(sum(amount_pesewas) filter (where status = 'owed' and payout_id is null), 0)::int as owed,
      coalesce(sum(amount_pesewas) filter (where status = 'owed' and payout_id is null and on_date >= date_trunc('month', now() at time zone 'UTC')::date), 0)::int as this_month,
      coalesce(sum(amount_pesewas) filter (where status = 'owed' and payout_id is not null), 0)::int as on_list,
      coalesce(sum(amount_pesewas) filter (where status = 'paid'), 0)::int as paid
    from affiliate_earning group by affiliate_id`)).rows as Array<{ affiliate_id: string, bookings: number, owed: number, this_month: number, on_list: number, paid: number }>
  const linked = (await db.execute(sql`select affiliate_id, count(*)::int as n from booking where affiliate_id is not null group by affiliate_id`)).rows as Array<{ affiliate_id: string, n: number }>
  const fixed = new Set(((await db.execute(sql`select affiliate_id from affiliate_earning where status = 'paid' union select affiliate_id from payout where affiliate_id is not null and status in ('paid', 'sending', 'awaiting_otp')`)).rows as Array<{ affiliate_id: string }>).map(x => x.affiliate_id))
  const wht = (await getTaxSettings()).settings.withholding
  // The year so far for each, on both paths (#568, D225), as Mark paid will count it
  const years = new Map<string, number>()
  for (const a of rows) years.set(a.id, await payeeYear(db, { partnerId: a.partnerOrganizationId, affiliateId: a.id }))
  return rows.map(a => {
    const s = sums.find(x => x.affiliate_id === a.id)
    // What to send when it's paid: what's owed less withholding tax (#549, D216), worked out the way Mark paid will
    // Only this month's off-list earnings can be marked paid by hand (D228)
    const w = withholdingOn(s?.this_month ?? 0, a.partnerOrganizationId ? { partnerId: a.partnerOrganizationId } : { individual: true }, years.get(a.id) ?? 0, wht)
    return {
      id: a.id, slug: a.slug, name: a.name, active: a.active, partnerOrganizationId: a.partnerOrganizationId,
      /** A tour organiser (#992, D429): their name and link are their page's, and their general share is the organisers' */
      organiser: !!a.organiserId,
      /** A tour organiser removed because they asked (D459): what they were paid is kept, and nothing about the row changes */
      gone: goneRow(a.slug),
      shareKind: a.shareKind, shareValue: a.shareValue, hasPayoutRecipient: !!a.payoutRecipientRef,
      /** Paid, or being paid: who they are is fixed (#747) */
      fixed: fixed.has(a.id),
      bookings: linked.find(x => x.affiliate_id === a.id)?.n ?? 0, earned: s?.bookings ?? 0, owedPesewas: s?.owed ?? 0, byHandPesewas: s?.this_month ?? 0, onPayoutPesewas: s?.on_list ?? 0, paidPesewas: s?.paid ?? 0,
      whtRateBp: w.rateBp, toSendPesewas: (s?.this_month ?? 0) - w.withheldPesewas
    }
  })
}

export interface AffiliateInput { slug: string, name: string, partnerOrganizationId?: string | null, shareKind: ShareKind | null, shareValue: number | null, payoutRecipientRef?: string | null, active: boolean }

function affiliateProblem(a: AffiliateInput): string | null {
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(a.slug)) return 'The link name: lower case letters, digits and dashes, 2 to 41 characters.'
  if ((a.shareKind == null) !== (a.shareValue == null)) return 'Give the share as a kind and a value, or leave both for the setting.'
  if (a.shareKind === 'margin_percent' && (a.shareValue! < 0 || a.shareValue! > 5000)) return 'A share of margin is 0% to 50%.'
  if (a.shareKind === 'fixed' && (a.shareValue! < 0 || a.shareValue! > 100000 || a.shareValue! % 100 !== 0)) return 'A fixed share is whole cedis, GH₵0 to GH₵1,000.'
  if (a.payoutRecipientRef && !/^RCP_[a-z0-9]{6,40}$/i.test(a.payoutRecipientRef)) return 'The payout recipient is Paystack\'s code (RCP_…), never a phone number.'
  return null
}

/**
 * Whether an affiliate has been paid anything, or a transfer to it is on its
 * way (#747, D320). From then on who it is stays fixed: its payouts, its
 * statements and its withholding tax are read through that link, so a new
 * partner would see them as its own, and GRA's figures would move with them.
 */
async function everPaid(tx: Tx, id: string): Promise<boolean> {
  // Its payouts are locked first: one being marked paid or sent now finishes, and is seen here as paid
  await tx.execute(sql`select id from payout where affiliate_id = ${id}::uuid order by id for update`)
  return await tx.$count(affiliateEarning, and(eq(affiliateEarning.affiliateId, id), eq(affiliateEarning.status, 'paid'))) > 0
    || await tx.$count(payout, and(eq(payout.affiliateId, id), inArray(payout.status, ['paid', 'sending', 'awaiting_otp']))) > 0
}

/** Adds or changes an affiliate: a reason, the history and the audit log; affects bookings made after it */
export async function saveAffiliate(id: string | null, input: AffiliateInput, opts: { userId: string, reason: string }) {
  const problem = affiliateProblem(input)
  if (problem) throw new BookingError(422, problem)
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    // The payout list's lock, as Mark paid takes it, so nobody pays it while its organisation changes (#747)
    if (id) await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
    const [before] = id ? await tx.select().from(affiliate).where(eq(affiliate.id, id)).for('update') : [null]
    if (id && !before) throw new BookingError(404, 'Affiliate not found')
    if (before && !(await tx.$count(affiliate, and(eq(affiliate.id, before.id), notAScout)))) throw new BookingError(409, 'This is a scout, not an affiliate. Change where they are paid in System → Scouts\' pay.')
    if (before && goneRow(before.slug)) throw new BookingError(409, 'They were removed because they asked. Only the record of what they were paid is kept.')
    // A tour organiser's name and link are their page's, which 82Brands checked, and they are a person (#992, D429)
    if (before?.organiserId && (input.slug !== before.slug || input.name !== before.name || input.partnerOrganizationId)) throw new BookingError(409, 'This is a tour organiser: their name and link are their page\'s. You can change their share, their payout recipient and whether they earn.')
    if (!before?.organiserId && /^(o|s|gone)-/.test(input.slug) && input.slug !== before?.slug) throw new BookingError(422, 'Links that start with o-, s- or gone- are for tour organisers and scouts. Choose another.')
    const [taken] = await tx.select({ id: affiliate.id }).from(affiliate).where(eq(affiliate.slug, input.slug)).limit(1)
    if (taken && taken.id !== id) throw new BookingError(409, 'Another affiliate has that link name.')
    const partnerOrganizationId = input.partnerOrganizationId === undefined ? (before?.partnerOrganizationId ?? null) : input.partnerOrganizationId
    const moved = !!before && partnerOrganizationId !== before.partnerOrganizationId
    if (moved && await everPaid(tx, before.id)) throw new BookingError(409, 'This affiliate has been paid, or a payment is on its way, so who they are can\'t change: their payments and tax would move too. Turn this one off and add a new affiliate with its own link.')
    // A field not sent (or a blank recipient) keeps what's on file: editing the share never clears the payout recipient.
    // Someone else never keeps the old one's account or TIN: Pay now would send the old one their money (#747)
    const values = { ...input, payoutRecipientRef: input.payoutRecipientRef || (moved ? null : before?.payoutRecipientRef ?? null), partnerOrganizationId, ...(moved ? { taxId: null } : {}) }
    // Only when it is chosen: an affiliate whose organisation stopped being a partner can still be turned off
    if (partnerOrganizationId && (!before || moved)) {
      const [org] = await tx.select({ isPartner: organization.isPartner }).from(organization).where(eq(organization.id, partnerOrganizationId)).limit(1)
      if (!org?.isPartner) throw new BookingError(422, 'That organisation isn\'t a partner.')
    }
    const [row] = id
      ? await tx.update(affiliate).set(values).where(eq(affiliate.id, id)).returning()
      : await tx.insert(affiliate).values(values).returning()
    // The payee's TIN (D257) never goes into the history
    const noTin = ({ taxId: _tin, ...rest }: typeof row & object) => rest
    // What it is owed goes to whoever it is now, so the tax held back on a payout still owed, or whose transfer failed, is theirs too
    if (moved) await rewithholdAffiliate(tx, row!.id, true)
    await tx.insert(settingChange).values({ key: `affiliate:${row!.id}`, before: before ? noTin(before) : null, after: noTin(row!), reason: opts.reason, changedBy: opts.userId })
    return row!
  })
  await trace({ action: id ? 'affiliate.changed' : 'affiliate.added', userId: opts.userId, subject: { type: 'affiliate', id: out.id }, facts: { reason: opts.reason } })
  return { id: out.id }
}

/** An affiliate's earnings, newest first */
export async function affiliateEarnings(id: string) {
  return getAdminDB().select().from(affiliateEarning).where(eq(affiliateEarning.affiliateId, id)).orderBy(desc(affiliateEarning.onDate)).limit(200)
}

/**
 * Marks an affiliate's owed earnings paid by hand, once their total reaches
 * the smallest payout (the setting; less carries to next month, D171). Since
 * #533 (D228) affiliates are paid on the payout list: this is only for this
 * month's earnings, paid early outside it; earnings of ended months belong
 * to the list and are refused here, so the two never pay the same earning.
 */
export async function markAffiliatePaid(id: string, opts: { userId: string, reference: string, expectPesewas: number }) {
  const { settings } = await getCodeSettings()
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    // The payout list's lock too (D225): a partner's payouts and its affiliate payments count one year, so they never count it at once
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
    await tx.execute(sql`select id from affiliate where id = ${id}::uuid for update`)
    // Only this month's earnings not on a payout (#533, D228): ended months are the payout list's, so the two never compete
    const monthStart = `${ghanaToday().slice(0, 7)}-01`
    const offList = await tx.select().from(affiliateEarning).where(and(eq(affiliateEarning.affiliateId, id), eq(affiliateEarning.status, 'owed'), isNull(affiliateEarning.payoutId)))
    if (offList.some(e => e.onDate < monthStart)) throw new BookingError(409, 'Earnings from months that have ended are paid on the payout list: build it on Payouts and pay them there.')
    const owed = offList
    const onList = ((await tx.execute(sql`select code from payout where affiliate_id = ${id}::uuid and status in ('owed', 'failed', 'sending', 'awaiting_otp') order by code`)).rows as Array<{ code: string }>).map(r => r.code)
    const total = owed.reduce((n, e) => n + e.amountPesewas, 0)
    if (!owed.length) throw new BookingError(409, `Nothing is owed off the payout list.${onList.length ? ` This affiliate's earnings are on ${onList.join(', ')} on Payouts: if you already sent the money, mark that payout paid there with your reference.` : ''}`)
    if (total < settings.affiliate.minPayoutPesewas) throw new BookingError(409, 'Less than the smallest payout: it carries to next month.')
    // Withholding tax (#549, D216): a person at the individuals' rate, a partner organisation at theirs, once the year passes the threshold
    const [a] = await tx.select({ partnerId: affiliate.partnerOrganizationId }).from(affiliate).where(eq(affiliate.id, id)).limit(1)
    // The year so far on both paths (#568, D225): its paid earnings and, for a partner organisation, its paid payouts
    const year = await payeeYear(tx, { partnerId: a?.partnerId ?? null, affiliateId: id })
    const w = withholdingOn(total, a?.partnerId ? { partnerId: a.partnerId } : { individual: true }, year, (await getTaxSettings()).settings.withholding)
    // What was sent must be what's left to send now (D216): settings or earnings may have changed since the page was opened
    if (total - w.withheldPesewas !== opts.expectPesewas) throw new BookingError(409, `The amount changed since you opened the list. Look again before marking it paid.${onList.length ? ` Earnings moved to ${onList.join(', ')} on Payouts: if you already sent the money, mark that payout paid there with your reference.` : ''}`)
    // The total withheld is the rate on the total (as the list showed), shared in proportion; the largest earning takes the remainder
    const shares = owed.map(e => Math.floor(w.withheldPesewas * e.amountPesewas / total))
    const largest = owed.reduce((m, e, i) => e.amountPesewas > owed[m]!.amountPesewas ? i : m, 0)
    shares[largest]! += w.withheldPesewas - shares.reduce((n, x) => n + x, 0)
    let withheld = 0
    // One moment for the whole payment, so its earnings read as one payment (#555)
    const paidAt = new Date()
    for (const [n, e] of owed.entries()) {
      const held = shares[n]!
      withheld += held
      await tx.update(affiliateEarning).set({ status: 'paid', paidAt, paidBy: opts.userId, reference: opts.reference, whtRateBp: w.rateBp, withheldPesewas: held }).where(eq(affiliateEarning.id, e.id))
    }
    // This payment may take a partner past the threshold: its owed payouts follow at once, not at the next build (D225)
    if (a?.partnerId) await rewithholdPartner(tx, a.partnerId)
    else await rewithholdAffiliate(tx, id)
    return { total, count: owed.length, whtRateBp: w.rateBp, withheld, sent: total - withheld }
  })
  await trace({ action: 'affiliate.paid', userId: opts.userId, subject: { type: 'affiliate', id }, facts: { amountPesewas: out.total, withheldPesewas: out.withheld, earnings: out.count, reference: opts.reference } })
  return out
}

// ---------------------------------------------------------------------------
// Offer codes (D100), now set in the dashboard (D171)
// ---------------------------------------------------------------------------

export async function listOfferCodes() {
  const rows = (await getAdminDB().execute(sql`
    select c.*, (select count(*)::int from booking b where b.promo_code = c.code and b.status not in ('expired', 'requested')) as used
    from promo_code c where c.kind = 'offer' and not c.founding order by c.created_at`)).rows as Array<Record<string, unknown>>
  return rows.map(r => ({
    code: r.code as string, label: r.label as string, amounts: r.amounts as Record<string, number>, minSpend: r.min_spend as Record<string, number>,
    maxUses: r.max_uses as number, startsOn: r.starts_on ? String(r.starts_on).slice(0, 10) : null, endsOn: r.ends_on ? String(r.ends_on).slice(0, 10) : null,
    active: r.active as boolean, used: r.used as number, fromDashboard: !!r.edited_at
  }))
}

/**
 * Adds or changes an offer code (D171): a reason, the history, the audit log;
 * marked as set in the dashboard so the seed leaves it alone. Bookings keep
 * the money off they were made with.
 */
export async function saveOfferCode(code: string, input: OfferInput, opts: { userId: string, reason: string, create: boolean }) {
  const db = getAdminDB()
  const themes = ((await db.execute(sql`select slug from theme`)).rows as Array<{ slug: string }>).map(t => t.slug)
  const problem = offerProblem(input, themes)
  if (problem) throw new BookingError(422, problem)
  if (!/^[A-Z0-9]{3,24}$/.test(code)) throw new BookingError(422, 'A code is 3 to 24 letters and digits.')
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(promoCode).where(eq(promoCode.code, code)).limit(1)
    if (opts.create && before) throw new BookingError(409, 'That code is taken.')
    if (!opts.create && (!before || before.kind !== 'offer' || before.founding)) throw new BookingError(404, 'Offer code not found')
    const values = { label: input.label.trim(), amounts: input.amounts, minSpend: input.minSpend, maxUses: input.maxUses, startsOn: input.startsOn, endsOn: input.endsOn, active: input.active, editedAt: new Date() }
    if (before) await tx.update(promoCode).set(values).where(eq(promoCode.code, code))
    else await tx.insert(promoCode).values({ code, kind: 'offer', ...values })
    await tx.insert(settingChange).values({ key: `promo:${code}`, before: before ? { ...before } : null, after: { code, ...values }, reason: opts.reason, changedBy: opts.userId })
  })
  await trace({ action: opts.create ? 'promo.added' : 'promo.changed', userId: opts.userId, subject: { type: 'promo_code' }, facts: { reason: opts.reason }, words: { about: code } })
  return { code }
}
