/**
 * @fileoverview Booking schema (slice 3, #35)
 *
 * A booking belongs to the host that sells it (D24): organization_id is the
 * host, each line names the organisation that supplies it. Holds keep slot
 * space while the guest pays, for System → Bookings' `holdMinutes`. Free space on a slot is
 * capacity − booked − the quantity of its active, unexpired holds, worked
 * out inside the transaction that locks the slot (TRD Availability), so an
 * expired hold stops counting the moment it expires; the sweep job only
 * tidies up. `slot.held` counts holds still marked active, so the slot sync
 * never deletes a slot someone holds.
 *
 * Guest contact details live only on `booking`; never log them, and audit
 * rows carry the booking code, not the contact (D27). RLS on with read
 * policies for the host's members; only the server writes.
 *
 * All money is integer pesewas. See docs/code/34-bookings.md.
 */

import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { groupMember, groupPlan } from './group'
import type { BookedTrip } from '../../../layers/catalogue/shared/utils/ridePrice'
import type { CancellationTier } from './organization'
import { product, slot, theme } from './catalogue'
import { corporateAccount } from './corporate'
// codes.ts imports `payout` back (affiliate_earning.payout_id): both references are lazy (`() => x.id`), so the cycle is safe
import { affiliate } from './codes'
import type { RefundTier } from './catalogue'

/** TRD booking states */
export const BOOKING_STATUSES = [
  'requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed',
  'balance_due', 'paid', 'completed', 'cancelled', 'refunded', 'expired'
] as const
export type BookingStatus = typeof BOOKING_STATUSES[number]

/** The policy as it was when the booking was made (T7): later edits never change it */
export interface BookingPolicySnapshot {
  slug: string
  name: string
  depositPercent: number
  balanceDaysBefore: number | null
  refundTiers: RefundTier[]
  usesPartnerTerms: boolean
  wording: Record<string, string>
  /** How a split of this booking is paid (#548, D192), from the occasion when booked; missing = all at once */
  splitPays?: 'full' | 'deposit'
}

/** An airport pick-up's arrival on its line (#540, D262): flight like "KL 589", landing 'HH:MM' Ghana time; or a drop-off's departure (#644, D298) */
export interface LineArrival {
  /** Removed when the guest is forgotten (#348) */
  flight?: string
  at: string
  people: number
  childSeats: number
  bags: number
  /** A drop-off for the flight home (#644): `at` is when the flight leaves; the line starts when the car does */
  out?: true
  /** The flight leaves the day after the car does (just after midnight, or early) */
  nextDay?: true
  /** Whoever booked said its people may share cars with flights landing close by (#737, D333) */
  share?: true
  /** The ride it shares: the first flight's place among the stop's arrivals (its line has the cars and their price), and when the first and last land */
  ride?: { n: number, first: string, last: string }
}

/** A stop's forecast as last checked (#135, D181) */
export interface LineWeather {
  checkedAt: string
  /** Rain in the hour (mm), wind (km/h) and temperature (°C) at the stop's time; null where the forecast has none */
  rainMm: number | null
  windKmh: number | null
  tempC: number | null
  /** Crosses the product's lines */
  over: boolean
  /** The best other departure the same day that stays under the lines and has room, if any */
  better: { time: string, rainMm: number | null, windKmh: number | null } | null
  /** A move can be asked: before the day, of a partner with someone to answer, not asked already */
  askable?: boolean
  /** Every other departure that day, with its weather, whether it has room and whether it crosses the lines */
  options: Array<{ time: string, rainMm: number | null, windKmh: number | null, room: boolean, over: boolean }>
}

export const booking = pgTable('booking', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host that sells it (D24) */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** e.g. SNCH-7KQ2MD; seeds the Paystack reference <code>-<attempt> */
  code: text('code').notNull().unique(),
  /** The phone's UUID for this submission: a retry returns the same booking (TRD Idempotency) */
  idempotencyKey: uuid('idempotency_key').notNull().unique(),
  /** sha256 of the request, so a reused key with a different trip is refused */
  requestHash: text('request_hash').notNull(),
  themeId: uuid('theme_id').references(() => theme.id, { onDelete: 'set null' }),
  themeSlug: text('theme_slug').notNull(),
  status: text('status').$type<BookingStatus>().notNull(),
  onDate: date('on_date').notNull(),
  nights: smallint('nights'),
  guests: smallint('guests').notNull(),
  currency: text('currency').notNull().default('GHS'),
  /** Null while a stop still needs a price (the quote path) */
  totalPesewas: integer('total_pesewas'),
  depositPesewas: integer('deposit_pesewas'),
  balancePesewas: integer('balance_pesewas'),
  balanceDueDate: date('balance_due_date'),
  policy: jsonb('policy').$type<BookingPolicySnapshot>(),
  /** The business rules it was made under, by group (D267; #661: `planner_day`, `near_you`, `airport_pickup`, D275); null for a booking made before, which reads as the defaults */
  rules: jsonb('rules').$type<Record<string, Record<string, number | string>>>(),
  /** The launch cancellation terms when booked (#659, D272): what applies where neither a stop nor the policy has terms; null (booked before) is the launch terms as built */
  launchTerms: jsonb('launch_terms').$type<RefundTier[]>(),
  /** When the holds run out if nothing is paid */
  holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
  /** The organiser: who the booking's messages go to. Never logged */
  contactName: text('contact_name').notNull(),
  contactPhone: text('contact_phone'),
  contactEmail: text('contact_email'),
  /** The guest asked to be forgotten (#47, #348, D125): name, phone, email and notes were cleared; money and partner records stay */
  forgottenAt: timestamp('forgotten_at', { withTimezone: true }),
  /** When the guest agreed to the terms: at submit, or for an agent's booking when the human ticks them before paying (#119, D85) */
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  /** Which booking terms they agreed to (#439, D133): BOOKING_TERMS_VERSION, set with terms_accepted_at; null before #439 */
  termsVersion: text('terms_version'),
  /**
   * What the guest said to the separate box for offers as they booked (#1331, D542), for `contact_phone` alone: ticked or
   * left empty, when, the exact words and the version of the privacy notice with them. All null where nobody was asked
   * (an assistant's booking, one somebody signed in from a team makes, no phone number, a funeral weekend, made before #1331). 82Brands' own: no host's or partner's route returns it
   */
  offersAgreed: boolean('offers_agreed'),
  offersAt: timestamp('offers_at', { withTimezone: true }),
  offersWording: text('offers_wording'),
  offersVersion: text('offers_version'),
  /** guest | admin (a signed-in sys-admin testing before booking opens) | agent (#119) */
  createdVia: text('created_via').notNull().default('guest'),
  /** Which assistant brought an agent's booking, as it named itself (#119, D85) */
  agentName: text('agent_name'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  /** Why it ended early: partner_declined | partner_timeout (#38, D80); guest (asked to cancel, their terms apply) | full_refund (a partner or the weather stopped the day) (#323, D84) */
  cancelReason: text('cancel_reason'),
  /** When it was cancelled (#323, D84): money paid before this follows the cancellation's refund, money after it goes back in full */
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  /** The offer code used (#275, D100), its amount off the total, and where the guest came from: utm source, medium and campaign, never personal data */
  promoCode: text('promo_code'),
  discountPesewas: integer('discount_pesewas').notNull().default(0),
  /** The part of `discount_pesewas` that is the organiser's place, once enough of the plan's people had paid (#1100, D493). `promo_code` is then the booking's code, or ORGANISER_PLACE when it had none */
  organiserRewardPesewas: integer('organiser_reward_pesewas').notNull().default(0),
  /** The part of total_pesewas that is in-stay orders (#66, D310), each paid by itself: the trip's own money leaves it out (`tripMoney()`) */
  inStayPesewas: integer('in_stay_pesewas').notNull().default(0),
  /** The affiliate whose link brought the booking (#62, D171), and the code terms it was made under, copied at submit */
  affiliateId: uuid('affiliate_id'),
  codeTerms: jsonb('code_terms').$type<Record<string, unknown>>(),
  /** The tax settings the booking was made under (#549, D215): later changes never touch it */
  taxTerms: jsonb('tax_terms').$type<Record<string, unknown>>(),
  /** Its total split into the amount before taxes and each tax, per line (D215); kept up to date when the booking's total changes */
  taxBreakdown: jsonb('tax_breakdown').$type<Record<string, unknown>>(),
  /** When the referrer's gift card for this booking was made, or 'none' was decided (D171) */
  referralSettledAt: timestamp('referral_settled_at', { withTimezone: true }),
  source: text('source'),
  medium: text('medium'),
  campaign: text('campaign'),
  /** Quote path (#39, D81): the last day the quote can be paid, the guest-facing note, and who sent it */
  quoteValidUntil: date('quote_valid_until'),
  quoteNote: text('quote_note'),
  quotedAt: timestamp('quoted_at', { withTimezone: true }),
  quotedBy: uuid('quoted_by').references(() => user.id, { onDelete: 'set null' }),
  /**
   * Booked from a shared plan (#101, D177): the group whose page shows it and whose members can pay a share.
   * Whether the booking is a surprise is read from the plan each time (#134, D180), so a plan made a surprise
   * after booking (or no longer one) says so everywhere.
   */
  groupPlanId: uuid('group_plan_id').references(() => groupPlan.id, { onDelete: 'restrict' }),
  /** Split payment (#101, D177): equal | choices | custom; null = one payer, the usual deposit and balance */
  split: text('split'),
  /** A team budget's split (#103, D219, D220): the company, the allowance per person and how many it covered; the split is stored as `custom` */
  teamBudget: jsonb('team_budget').$type<{ company: string, allowancePesewas: number, people: number, allowancesPesewas?: number }>(),
  /** Confirmed on credit (#583, D254): when, and the day what is left is due (the trip's last day plus the company's days) */
  onCreditAt: timestamp('on_credit_at', { withTimezone: true }),
  /** When staff last sent each kind of message (booking, quote…), so two taps are one message (#378; its own state since #1037, D427) */
  messagesSent: jsonb('messages_sent').$type<Record<string, string>>(),
  creditDueOn: date('credit_due_on'),
  /**
   * Cancelled on credit with the app invoicing the charge (#632, D287): what the terms keep, 0 for nothing; the day it is
   * due is then `credit_due_on`. Null while it stands, and when Finance settles the cancellation by hand
   */
  cancelChargePesewas: integer('cancel_charge_pesewas'),
  /**
   * Cancelled on credit and settled by hand (#921, D394): when Finance put the partners' and host's shares of the charge
   * the company paid by bank on the payout list. Null until then, so nothing already paid by hand ever joins
   */
  chargeSharesAt: timestamp('charge_shares_at', { withTimezone: true }),
  /** The company's reminders about it (#633, D286): one before the due day, one after, each with what became of it; no address */
  creditReminders: jsonb('credit_reminders').$type<Partial<Record<'before' | 'after', { status: 'sending' | 'sent' | 'held' | 'failed' | 'not_sent', at: string, invoice?: string, why?: 'no_billing_email' | 'no_invoice' | 'out_of_date' | 'not_configured' }>>>(),
  /** The company this booking is for (#63, D223): its rate card starts the quote, and its invoices name it (D224) */
  corporateAccountId: uuid('corporate_account_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('booking_id_org_unique').on(t.id, t.organizationId),
  index('booking_status_hold_idx').on(t.status, t.holdExpiresAt),
  // The host's bookings, for its guests list (#424)
  index('booking_organization_idx').on(t.organizationId),
  check('booking_status_check', sql`${t.status} in ('requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed', 'cancelled', 'refunded', 'expired')`),
  check('booking_money_check', sql`coalesce(${t.totalPesewas}, 0) >= 0 and coalesce(${t.depositPesewas}, 0) >= 0 and coalesce(${t.balancePesewas}, 0) >= 0`),
  check('booking_guests_check', sql`${t.guests} between 1 and 200 and (${t.nights} is null or ${t.nights} between 1 and 30)`),
  check('booking_contact_check', sql`${t.contactPhone} is not null or ${t.contactEmail} is not null or ${t.forgottenAt} is not null`),
  check('booking_created_via_check', sql`${t.createdVia} in ('guest', 'admin', 'agent')`),
  check('booking_terms_check', sql`${t.termsAcceptedAt} is not null or ${t.createdVia} = 'agent'`),
  check('booking_offers_check', sql`(${t.offersAgreed} is null) = (${t.offersAt} is null) and (${t.offersAgreed} is not true or (${t.offersWording} is not null and ${t.offersVersion} is not null))`),
  // The latest answer from a number, for come-back messages (D511)
  index('booking_offers_idx').on(t.contactPhone, t.offersAt).where(sql`${t.offersAgreed} is not null`),
  check('booking_quoted_check', sql`${t.status} <> 'quoted' or (${t.quoteValidUntil} is not null and ${t.totalPesewas} is not null and ${t.depositPesewas} is not null)`),
  check('booking_in_stay_check', sql`${t.inStayPesewas} >= 0 and (${t.inStayPesewas} = 0 or ${t.inStayPesewas} <= ${t.totalPesewas})`),
  check('booking_discount_check', sql`${t.discountPesewas} >= 0 and (${t.discountPesewas} = 0 or ${t.promoCode} is not null)`),
  check('booking_organiser_reward_check', sql`${t.organiserRewardPesewas} between 0 and ${t.discountPesewas}`),
  check('booking_attribution_check', sql`coalesce(${t.source}, '') ~ '^[a-z0-9._-]{0,60}$' and coalesce(${t.medium}, '') ~ '^[a-z0-9._-]{0,60}$' and coalesce(${t.campaign}, '') ~ '^[a-z0-9._-]{0,60}$'`),
  index('booking_promo_idx').on(t.promoCode).where(sql`${t.promoCode} is not null`),
  check('booking_cancel_reason_check', sql`${t.cancelReason} is null or ${t.cancelReason} in ('partner_declined', 'partner_timeout', 'guest', 'full_refund')`),
  // Awaiting payment always has a total and a deadline
  index('booking_group_plan_idx').on(t.groupPlanId).where(sql`${t.groupPlanId} is not null`),
  check('booking_cancel_charge_check', sql`${t.cancelChargePesewas} is null or (${t.cancelChargePesewas} >= 0 and ${t.onCreditAt} is not null and ${t.status} in ('cancelled', 'refunded'))`),
  check('booking_charge_shares_check', sql`${t.chargeSharesAt} is null or (${t.cancelChargePesewas} is null and ${t.onCreditAt} is not null and ${t.status} in ('cancelled', 'refunded'))`),
  check('booking_split_check', sql`${t.split} is null or ${t.split} in ('equal', 'choices', 'custom')`),
  foreignKey({
    name: 'booking_corporate_account_same_org_fk',
    columns: [t.corporateAccountId, t.organizationId],
    foreignColumns: [corporateAccount.id, corporateAccount.organizationId]
  }).onDelete('restrict'),
  index('booking_corporate_account_idx').on(t.corporateAccountId).where(sql`${t.corporateAccountId} is not null`),
  check('booking_awaiting_payment_check', sql`${t.status} <> 'awaiting_payment' or (${t.totalPesewas} is not null and ${t.depositPesewas} is not null and ${t.holdExpiresAt} is not null)`)
])

/**
 * One stop of a booking, priced and copied at submit (T7). Names the
 * organisation that supplies it (D24). A line without a product is a stop
 * the occasion has but nobody sells yet (quote path, "to confirm").
 */
export const bookingLine = pgTable('booking_line', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  productId: uuid('product_id'),
  supplierOrganizationId: uuid('supplier_organization_id').references(() => organization.id, { onDelete: 'restrict' }),
  productSlug: text('product_slug').notNull(),
  label: text('label').notNull(),
  priceBasis: text('price_basis'),
  /** instant | on_request | quote: how this line confirms */
  bookingMode: text('booking_mode').notNull(),
  sortOrder: smallint('sort_order').notNull(),
  /** Day of the trip (0 = arrival) and its date */
  day: smallint('day').notNull().default(0),
  onDate: date('on_date').notNull(),
  /**
   * How many of the group this stop is for, when it isn't everyone (#207, #829, D363): two of eight take a car, or
   * each flat its own few. Null: everyone, a flight (`arrival` has its people), or a line made before it was kept
   */
  guests: smallint('guests'),
  /** 'HH:MM' of the departure held, '' for all day or none */
  startTime: text('start_time').notNull().default(''),
  units: integer('units'),
  unitLabel: text('unit_label'),
  /** Null on a stay whose nights cost different rates: `nightRates` has each (#209) */
  unitPricePesewas: integer('unit_price_pesewas'),
  amountPesewas: integer('amount_pesewas'),
  /** A stay's nights by rate, as priced (#209, D313): guest prices only; null when every night was the weekday rate */
  nightRates: jsonb('night_rates').$type<{ rate: 'weekday' | 'weekend' | 'peak', nights: number, unitPricePesewas: number }[]>(),
  /** A ride priced by the trip (#1121, D531): where from and to, the road it was priced by, and how long the car waits, kept as they were priced */
  trip: jsonb('trip').$type<BookedTrip>(),
  /** held (space kept) | requested (the partner confirms) | to_price (quote path) | quoted (priced by a quote, #39) | accepted | declined | cancelled */
  status: text('status').notNull(),
  /** The partner is asked to confirm this line: on request, or past the day's instant allotment (D8, #38) */
  asked: boolean('asked').notNull().default(false),
  /** When the partner must answer by (D8's window, from payment); then it times out and the booking is refunded (D80) */
  partnerDueAt: timestamp('partner_due_at', { withTimezone: true }),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  answeredBy: uuid('answered_by').references(() => user.id, { onDelete: 'set null' }),
  /** partner (said no) | timeout (no answer in time) */
  declineReason: text('decline_reason'),
  /** Why the partner said no, when they answered themselves (#64, D168): full | closed | too_many | other. Never shown to the guest */
  partnerReason: text('partner_reason'),
  /** When the partner was told about this ask by SMS and email (#64, D168); once per asked line */
  partnerNotifiedAt: timestamp('partner_notified_at', { withTimezone: true }),
  /**
   * The latest forecast for this stop (#135, D181): when it was checked, the
   * rain and wind at its time, whether that crosses the product's lines, and
   * a better departure the same day if there is one. Null until checked
   */
  weather: jsonb('weather').$type<LineWeather>(),
  /** The guest's weather warning, once per channel: email and sms each sent | held | no_address | not_configured | failed | sending (#135, D181); whatsapp sent | held once it has it (#817, D349) */
  weatherTold: jsonb('weather_told').$type<Record<string, string>>(),
  /** The guest kept the time after a warning (#135): no more suggestions for it */
  weatherKeptAt: timestamp('weather_kept_at', { withTimezone: true }),
  /** A move the guest asked for (#135, D181): the departure, when asked, when the partner was told, and the answer (yes | no) */
  moveTo: text('move_to'),
  moveAskedAt: timestamp('move_asked_at', { withTimezone: true }),
  moveNotifiedAt: timestamp('move_notified_at', { withTimezone: true }),
  moveAnswer: text('move_answer'),
  moveAnsweredAt: timestamp('move_answered_at', { withTimezone: true }),
  /** The guest told the answer to their move, once per channel: email and sms each sent | held | no_address | not_configured | failed | sending (#536, D229); whatsapp as in `weatherTold` */
  moveAnswerTold: jsonb('move_answer_told').$type<Record<string, string>>(),
  /** The product's own cancellation terms as they were at submit (D75, D84, T7); null means the booking's policy applies */
  refundTiers: jsonb('refund_tiers').$type<RefundTier[]>(),
  /**
   * What the partner is paid per unit, copied at submit like the price (T7, #46, D124): the net rate, or the
   * guest price less our commission. Null for the host's own products and for lines booked before #46
   */
  unitNetPesewas: integer('unit_net_pesewas'),
  /**
   * What the partner is paid for the whole line, copied at submit, when its nights have different rates (#209,
   * D313): `unitNetPesewas` is then the average a unit, for show. Null: units × `unitNetPesewas`
   */
  netPesewas: integer('net_pesewas'),
  /** What the partner keeps when the guest cancels, copied at submit (D9 scale or the product's Schedule A row, #46) */
  partnerTerms: jsonb('partner_terms').$type<CancellationTier[]>(),
  /** Swapped out for an indoor stop because of the weather (#590, D261): the line is cancelled, and its partner keeps what its terms keep, from this day (D84) */
  swappedAt: timestamp('swapped_at', { withTimezone: true }),
  /**
   * An airport pick-up's arrival (#540, D262): the flight, landing time (Ghana), people, children's
   * seats and big bags. Guest data: shown to the guest, the host's staff and the pick-up's partner only,
   * never in the public API, logs or audit details
   */
  arrival: jsonb('arrival').$type<LineArrival>(),
  /** Ordered in the flat during the stay (#66, D310): shown under In your flat, never on the trip card or the live day */
  stayOrderId: uuid('stay_order_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('booking_line_id_org_unique').on(t.id, t.organizationId),
  foreignKey({
    name: 'booking_line_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  foreignKey({
    name: 'booking_line_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('restrict'),
  index('booking_line_booking_idx').on(t.bookingId),
  check('booking_line_status_check', sql`${t.status} in ('held', 'requested', 'to_price', 'quoted', 'accepted', 'declined', 'cancelled')`),
  check('booking_line_decline_reason_check', sql`${t.declineReason} is null or ${t.declineReason} in ('partner', 'timeout')`),
  index('booking_line_partner_due_idx').on(t.partnerDueAt).where(sql`${t.status} = 'requested'`),
  check('booking_line_partner_reason_check', sql`${t.partnerReason} is null or ${t.partnerReason} in ('full', 'closed', 'too_many', 'other')`),
  check('booking_line_move_check', sql`(${t.moveTo} is null or ${t.moveTo} ~ '^[0-2][0-9]:[0-5][0-9]$') and (${t.moveAnswer} is null or ${t.moveAnswer} in ('yes', 'no'))`),
  index('booking_line_supplier_idx').on(t.supplierOrganizationId, t.onDate),
  check('booking_line_mode_check', sql`${t.bookingMode} in ('instant', 'on_request', 'quote')`),
  check('booking_line_money_check', sql`coalesce(${t.unitPricePesewas}, 0) >= 0 and coalesce(${t.amountPesewas}, 0) >= 0 and coalesce(${t.units}, 0) >= 0`),
  check('booking_line_guests_check', sql`${t.guests} is null or ${t.guests} >= 1`),
  check('booking_line_net_check', sql`coalesce(${t.unitNetPesewas}, 0) >= 0`),
  check('booking_line_nights_net_check', sql`${t.netPesewas} is null or (${t.netPesewas} >= 0 and ${t.unitNetPesewas} is not null)`)
])

/**
 * Space kept on one slot for one booking line (TRD Availability): one row
 * per slot, so a stay holds each of its nights. Counts against the slot
 * while `status = 'active'` and `expires_at` is in the future.
 */
export const hold = pgTable('hold', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  bookingLineId: uuid('booking_line_id').notNull(),
  /** A slot with holds is never deleted (restrict); the sync closes it instead */
  slotId: uuid('slot_id').notNull().references(() => slot.id, { onDelete: 'restrict' }),
  quantity: integer('quantity').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  /** active | converted (became a booking) | released | expired */
  status: text('status').notNull().default('active'),
  /** Places held for a weather change (#590, D261) on a booking that already has its own: kept until the guest pays the difference */
  weatherChangeId: uuid('weather_change_id'),
  /** Places held for one item of an in-stay order (#66, D310) while the guest pays for it */
  stayOrderItemId: uuid('stay_order_item_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('hold_stay_order_item_idx').on(t.stayOrderItemId).where(sql`${t.stayOrderItemId} is not null`),
  foreignKey({
    name: 'hold_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  foreignKey({
    name: 'hold_line_same_org_fk',
    columns: [t.bookingLineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('cascade'),
  index('hold_slot_active_idx').on(t.slotId).where(sql`${t.status} = 'active'`),
  index('hold_booking_idx').on(t.bookingId),
  index('hold_expiry_idx').on(t.expiresAt).where(sql`${t.status} = 'active'`),
  check('hold_quantity_check', sql`${t.quantity} > 0`),
  check('hold_status_check', sql`${t.status} in ('active', 'converted', 'released', 'expired')`)
])

/**
 * Who pays (#104, D31 groundwork). Phase 0 has one: number 1, the organiser,
 * whose contact is the booking's (so nothing is copied here). Split payment
 * (#98, Phase 1) adds payers 2, 3… with their own contact and share.
 */
export const bookingPayer = pgTable('booking_payer', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  /** 1 is the organiser; references for others carry P<n> */
  number: smallint('number').notNull(),
  isOrganiser: boolean('is_organiser').notNull().default(false),
  /** Null for the organiser (the booking holds their contact). Never logged */
  name: text('name'),
  phone: text('phone'),
  email: text('email'),
  /** What this payer owes; null = whatever the booking still needs (one payer) */
  /** This payer asked to be forgotten (#47, #348, D125): name, phone and email were cleared */
  forgottenAt: timestamp('forgotten_at', { withTimezone: true }),
  sharePesewas: integer('share_pesewas'),
  /** The group member this payer is (#101, D177), so the group page offers them their share; null for the organiser's own row only when not from a group */
  groupMemberId: uuid('group_member_id').references(() => groupMember.id, { onDelete: 'set null' }),
  /**
   * due: owes their share; covered: the organiser took on what they hadn't paid;
   * dropped: dropped out before paying, their share spread over the others (D178).
   * A covered or dropped payer's share counts as what they paid.
   */
  status: text('status').notNull().default('due'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('booking_payer_id_org_unique').on(t.id, t.organizationId),
  unique('booking_payer_number_unique').on(t.bookingId, t.number),
  foreignKey({
    name: 'booking_payer_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  check('booking_payer_number_check', sql`${t.number} between 1 and 200`),
  check('booking_payer_organiser_check', sql`${t.isOrganiser} = (${t.number} = 1)`),
  check('booking_payer_share_check', sql`${t.sharePesewas} is null or ${t.sharePesewas} > 0`),
  check('booking_payer_status_check', sql`${t.status} in ('due', 'covered', 'dropped') and (${t.status} = 'due' or ${t.number} > 1)`)
])

/**
 * One Paystack charge attempt (#104): a booking has several, each naming its
 * payer and its own reference, `<code>-<attempt>` for the organiser and
 * `<code>-P<n>-<attempt>` for other payers (D31). Only the server moves
 * `status` on, after verifying with Paystack (#37).
 */
export const payment = pgTable('payment', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  payerId: uuid('payer_id').notNull(),
  /** deposit | balance | full | share */
  purpose: text('purpose').notNull(),
  attempt: smallint('attempt').notNull(),
  reference: text('reference').notNull().unique(),
  amountPesewas: integer('amount_pesewas').notNull(),
  currency: text('currency').notNull().default('GHS'),
  /** initialized | success | failed | abandoned | mismatch (Paystack disagreed with our amount or currency) */
  status: text('status').notNull().default('initialized'),
  /** Paystack's checkout page for this attempt, reused if the guest taps Pay again */
  authorizationUrl: text('authorization_url'),
  paystackTransactionId: bigint('paystack_transaction_id', { mode: 'number' }),
  channel: text('channel'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  /** paystack | gift_card (#62, D170): a gift card pays with no Paystack reference; its refunds go back onto the card */
  method: text('method').notNull().default('paystack'),
  giftCardId: uuid('gift_card_id'),
  /** The weather change this pays the difference for (#590, D261): applied only once the server has verified it; a balance payment otherwise */
  weatherChangeId: uuid('weather_change_id'),
  /** The in-stay order this pays for (#66, D310): applied only once the server has verified it; never part of the trip's own money */
  stayOrderId: uuid('stay_order_id'),
  /** The organiser paid every part of that change still open, not only their own (#642, D288) */
  coversRest: boolean('covers_rest').notNull().default(false),
  /** Counts as nothing on the booking: owed back in full and left for a person to refund (System → Weather, D268), or one person's part of a weather change waiting for the others' (#642, D288) */
  refundHeldAt: timestamp('refund_held_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('payment_id_org_unique').on(t.id, t.organizationId),
  check('payment_method_check', sql`${t.method} in ('paystack', 'gift_card') and (${t.method} = 'paystack') = (${t.giftCardId} is null)`),
  unique('payment_payer_attempt_unique').on(t.payerId, t.attempt),
  foreignKey({
    name: 'payment_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'payment_payer_same_org_fk',
    columns: [t.payerId, t.organizationId],
    foreignColumns: [bookingPayer.id, bookingPayer.organizationId]
  }).onDelete('restrict'),
  index('payment_booking_idx').on(t.bookingId),
  check('payment_amount_check', sql`${t.amountPesewas} > 0`),
  check('payment_attempt_check', sql`${t.attempt} >= 1`),
  check('payment_purpose_check', sql`${t.purpose} in ('deposit', 'balance', 'full', 'share')`),
  check('payment_status_check', sql`${t.status} in ('initialized', 'success', 'failed', 'abandoned', 'mismatch')`)
])

/**
 * A refund of one payment (#104): full or partial, as many as the payment
 * allows. `pending` until Paystack's refund.processed or refund.failed (#37).
 */
export const paymentRefund = pgTable('payment_refund', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  paymentId: uuid('payment_id').notNull(),
  /** What was owed. Paystack was asked for this and `rounded_up_pesewas` */
  amountPesewas: integer('amount_pesewas').notNull(),
  /** Added so Paystack would take it: it sends nothing under GH₵1 (#981, D390). Out of our money, never owed again by anyone */
  roundedUpPesewas: integer('rounded_up_pesewas').notNull().default(0),
  /** admin | late_payment | partner_declined | cancelled | overpaid (a second payment for what was already paid) */
  reason: text('reason').notNull(),
  /** The weather change that lowered the payer's share by this much (#642, D288), so it no longer counts toward it; null for any other refund */
  weatherChangeId: uuid('weather_change_id'),
  /**
   * Made by hand so that a cheaper day can be chosen (#1062, D395): how much of it has come off the price so far, as the
   * booking moved to cheaper days. Null for a goodwill, and for every other refund
   */
  priceOffPesewas: integer('price_off_pesewas'),
  /** …and the trip's price it comes off below: what the trip cost when it was made, less what earlier ones still wait to take */
  priceOffFromPesewas: integer('price_off_from_pesewas'),
  /** pending | processed | failed */
  status: text('status').notNull().default('pending'),
  paystackRefundId: bigint('paystack_refund_id', { mode: 'number' }).unique(),
  /** When Paystack paid it out (#47): the month the totals count it in, set once */
  processedAt: timestamp('processed_at', { withTimezone: true }),
  requestedBy: uuid('requested_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('payment_refund_rounded_up_check', sql`${t.roundedUpPesewas} >= 0 and ${t.roundedUpPesewas} < 100`),
  foreignKey({
    name: 'payment_refund_payment_same_org_fk',
    columns: [t.paymentId, t.organizationId],
    foreignColumns: [payment.id, payment.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'payment_refund_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('restrict'),
  index('payment_refund_payment_idx').on(t.paymentId),
  // Refunds per booking, for the guests list's money in (#424)
  index('payment_refund_booking_idx').on(t.bookingId),
  check('payment_refund_price_off_check', sql`${t.priceOffPesewas} is null or (${t.priceOffPesewas} between 0 and ${t.amountPesewas} and ${t.reason} = 'admin' and ${t.priceOffFromPesewas} is not null)`),
  check('payment_refund_amount_check', sql`${t.amountPesewas} > 0`),
  check('payment_refund_status_check', sql`${t.status} in ('pending', 'processed', 'failed')`),
  check('payment_refund_reason_check', sql`${t.reason} in ('admin', 'late_payment', 'partner_declined', 'cancelled', 'overpaid')`)
])

/**
 * Offer codes (#275, D100): platform content, like themes, loaded from
 * seeds/promo-codes.json. A code takes a fixed amount off an occasion's total
 * (`amounts`, pesewas per theme slug; occasions not listed don't qualify), for
 * at most `max_uses` bookings while it is active and inside its dates. The
 * discount comes out of 82Brands' margin: booking lines and partners' rates
 * are untouched. `min_spend` sets the day's total, by occasion, below which
 * the code doesn't apply (#445, D126). Server only (RLS on, no policy).
 */
export const promoCode = pgTable('promo_code', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Upper case, as typed by guests: letters and digits */
  code: text('code').notNull().unique(),
  label: text('label').notNull(),
  amounts: jsonb('amounts').$type<Record<string, number>>().notNull(),
  /** The day's total before the code, in pesewas, below which it doesn't apply, by occasion; {} for none (#445, D126) */
  minSpend: jsonb('min_spend').$type<Record<string, number>>().notNull().default({}),
  maxUses: integer('max_uses').notNull(),
  startsOn: date('starts_on'),
  endsOn: date('ends_on'),
  active: boolean('active').notNull().default(true),
  /** offer (D100) | referral | affiliate (#62, D171) */
  kind: text('kind').notNull().default('offer'),
  /** A referral code's owner: the booking that earned it; the owner's own phone and email can't use it (D171) */
  ownerBookingId: uuid('owner_booking_id'),
  affiliateId: uuid('affiliate_id'),
  /**
   * A founding guest's invitation (#65, D315): one booking, a percent off the host's own rooms from
   * System → Gift cards and codes → Settings, never the amounts above. Not an offer code: listed apart
   */
  founding: boolean('founding').notNull().default(false),
  /** Set once a sys-admin changes the code in the dashboard: the seed file no longer overwrites it (D171) */
  editedAt: timestamp('edited_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('promo_code_code_check', sql`${t.code} ~ '^[A-Z0-9]{3,24}$'`),
  check('promo_code_kind_check', sql`${t.kind} in ('offer', 'referral', 'affiliate')`),
  index('promo_code_owner_idx').on(t.ownerBookingId),
  check('promo_code_max_uses_check', sql`${t.maxUses} >= 0`)
])

/**
 * Receipts sent to guests (#41, D101): one per payment and per processed
 * refund, per channel, so a retried job never sends twice. `held` means the
 * outbox kept it back (D88, sending not live); `no_address` that the payer
 * gave no email (SMS takes those, #44). The address is never stored here.
 */
export const receipt = pgTable('receipt', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  /** payment | refund */
  kind: text('kind').notNull(),
  /** The payment's or the refund's id */
  subjectId: uuid('subject_id').notNull(),
  /** email | sms */
  channel: text('channel').notNull().default('email'),
  /** sending | sent | held | no_address | not_configured | failed */
  status: text('status').notNull().default('sending'),
  /** The provider's message id, when it sent */
  providerId: text('provider_id'),
  /** Why it wasn't sent, in a sentence; never an address */
  error: text('error'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('receipt_subject_channel_unique').on(t.kind, t.subjectId, t.channel),
  index('receipt_booking_idx').on(t.bookingId),
  foreignKey({
    name: 'receipt_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  check('receipt_kind_check', sql`${t.kind} in ('payment', 'refund')`),
  check('receipt_channel_check', sql`${t.channel} in ('email', 'sms')`),
  check('receipt_status_check', sql`${t.status} in ('sending', 'sent', 'held', 'no_address', 'not_configured', 'failed')`)
])


/**
 * A phone that asked for reminders about one booking (#246, D149): the
 * browser's web push subscription, given on the booking page when the guest
 * taps "Remind me on this phone". The endpoint is a push service's address
 * (Google, Mozilla, Apple, Microsoft) and the keys encrypt what we send; none
 * of it names the guest. Ended (not deleted) when the push service says the
 * phone has gone, when the guest turns it off, and when the guest is
 * forgotten (D125), so an ended row is never sent to again.
 */
export const pushSubscription = pgTable('push_subscription', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  /** Why it ended: gone (the push service said 404 or 410), off (the guest), forgotten */
  endedWhy: text('ended_why'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('push_subscription_booking_endpoint_unique').on(t.bookingId, t.endpoint),
  index('push_subscription_booking_idx').on(t.bookingId),
  foreignKey({
    name: 'push_subscription_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  check('push_subscription_ended_why_check', sql`${t.endedWhy} is null or ${t.endedWhy} in ('gone', 'off', 'forgotten')`)
])

/**
 * Each push reminder, once per booking, kind and date (#246, D149): claimed
 * before it is sent, so a second run or a second server sends nothing.
 * `due_on` is the date it is about (the trip day or the balance date), so a
 * moved trip is reminded again. Status: sending, sent (to at least one
 * phone), held (the outbox, D88), none (no phone could take it), failed.
 */
export const pushReminder = pgTable('push_reminder', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  /** trip | balance */
  kind: text('kind').notNull(),
  dueOn: date('due_on').notNull(),
  status: text('status').notNull().default('sending'),
  /** How many phones took it */
  sent: integer('sent').notNull().default(0),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('push_reminder_booking_kind_due_unique').on(t.bookingId, t.kind, t.dueOn),
  foreignKey({
    name: 'push_reminder_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  check('push_reminder_kind_check', sql`${t.kind} in ('trip', 'balance')`),
  check('push_reminder_status_check', sql`${t.status} in ('sending', 'sent', 'held', 'none', 'failed')`)
])

/**
 * A reminder to one payer on a split booking (#102, D218): the payer's own
 * ledger for the guest message dispatcher, one row per round and channel.
 * Rounds: `start` (just after the split), `last` (three hours before the
 * deadline), `balance7:<date>` and `balance1:<date>` (before the balance date
 * of a split paid by deposit, #1000, D461; without the date before that), and `nudge:<n>` when an organiser taps Remind (the n-th).
 * Never holds an address, a number or the text.
 */
export const payerReminder = pgTable('payer_reminder', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  payerId: uuid('payer_id').notNull().references(() => bookingPayer.id, { onDelete: 'cascade' }),
  round: text('round').notNull(),
  /** email | sms | whatsapp (noted once it has gone or was held; whether it arrived is in message_log, #830) */
  channel: text('channel').notNull(),
  /** sending | sent | held | no_address | not_configured | failed */
  status: text('status').notNull().default('sending'),
  providerId: text('provider_id'),
  error: text('error'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('payer_reminder_round_channel_unique').on(t.payerId, t.round, t.channel),
  index('payer_reminder_booking_idx').on(t.bookingId),
  foreignKey({
    name: 'payer_reminder_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  check('payer_reminder_round_check', sql`${t.round} ~ '^(start|last|balance[17](:[0-9]{4}-[0-9]{2}-[0-9]{2})?|nudge:[0-9]{1,4})$'`),
  check('payer_reminder_channel_check', sql`${t.channel} in ('email', 'sms', 'whatsapp')`),
  check('payer_reminder_status_check', sql`${t.status} in ('sending', 'sent', 'held', 'no_address', 'not_configured', 'failed')`)
])

/**
 * Payout (#46, D124): what a host owes one partner (or, from #533 and D228,
 * one affiliate: its earnings on the host's bookings of completed months), built each Monday from
 * delivered stops and late guest cancellations (PRD Payouts, TRD Partner
 * payouts). A partner has at most one open (`owed`) payout per host: new
 * items join it until it is paid. Paid by hand with the mobile-money
 * reference, or by Paystack transfer (pay now) behind NUXT_PAYOUTS_ENABLED.
 */
export const payout = pgTable('payout', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host that owes it */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** The partner it pays; the host itself when it pays the host for its own stops (#730, D328); null when it pays an affiliate (#533, D228) */
  partnerOrganizationId: uuid('partner_organization_id')
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** The affiliate it pays (#533, D228): its earnings on this host's bookings, monthly; a person or a partner organisation */
  affiliateId: uuid('affiliate_id').references(() => affiliate.id, { onDelete: 'restrict' }),
  /** PO-<yyyymmdd>-<n>: the Monday of the list it was first on, then a number */
  code: text('code').notNull().unique(),
  /** The Monday of the list it was first on */
  weekOf: date('week_of').notNull(),
  /** owed | sending (a transfer is out) | awaiting_otp (Paystack holds it for the code, D25) | paid | failed (the transfer failed or was reversed; owed again) */
  status: text('status').notNull().default('owed'),
  amountPesewas: integer('amount_pesewas').notNull().default(0),
  /** Withholding tax (#549, D216): services | goods | works | exempt, the rate in basis points and what's held back; the partner is paid amount − withheld */
  whtKind: text('wht_kind'),
  whtRateBp: integer('wht_rate_bp').notNull().default(0),
  withheldPesewas: integer('withheld_pesewas').notNull().default(0),
  /** Already with the partner: what Paystack split to it at checkout for these stops (#67, D290; the sum of its payout_credit rows). Left to pay = amount − withheld − split */
  splitPesewas: integer('split_pesewas').notNull().default(0),
  /** 82Brands' subscription taken off a host's own payout (#731, D329; the sum of its host_charge_take rows): left to pay = amount − withheld − split − charge */
  chargePesewas: integer('charge_pesewas').notNull().default(0),
  /** manual (mobile money by hand) | paystack (pay now); null while owed, and for one paid whole at checkout (#67) */
  method: text('method'),
  /** The mobile-money reference typed by hand, or our Paystack transfer reference */
  reference: text('reference'),
  /** Paystack's transfer code (TRF_…), for the OTP and the webhook */
  transferCode: text('transfer_code'),
  /** Why the last transfer failed, in a sentence; never a phone or account number */
  failure: text('failure'),
  /** When the last transfer was claimed (#46): a transfer Paystack doesn't know yet counts as nothing sent only 10 minutes after this */
  sentAt: timestamp('sent_at', { withTimezone: true }),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  paidBy: uuid('paid_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('payout_id_org_unique').on(t.id, t.organizationId),
  // One open payout per partner per host: new items join it
  uniqueIndex('payout_one_open_idx').on(t.organizationId, t.partnerOrganizationId).where(sql`${t.status} = 'owed'`),
  // One open payout per affiliate per host too (#533, D228)
  uniqueIndex('payout_affiliate_open_idx').on(t.organizationId, t.affiliateId).where(sql`${t.status} = 'owed' and ${t.affiliateId} is not null`),
  // Exactly one payee: a partner or an affiliate (D228)
  check('payout_payee_check', sql`(${t.partnerOrganizationId} is null) <> (${t.affiliateId} is null)`),
  index('payout_org_idx').on(t.organizationId, t.weekOf),
  uniqueIndex('payout_transfer_idx').on(t.transferCode).where(sql`${t.transferCode} is not null`),
  check('payout_status_check', sql`${t.status} in ('owed', 'sending', 'awaiting_otp', 'paid', 'failed')`),
  check('payout_method_check', sql`${t.method} is null or ${t.method} in ('manual', 'paystack')`),
  check('payout_amount_check', sql`${t.amountPesewas} >= 0`),
  check('payout_withheld_check', sql`${t.withheldPesewas} >= 0 and ${t.withheldPesewas} <= ${t.amountPesewas} and ${t.whtRateBp} between 0 and 3000`),
  check('payout_split_check', sql`${t.splitPesewas} >= 0 and ${t.splitPesewas} <= ${t.amountPesewas} - ${t.withheldPesewas}`),
  check('payout_charge_check', sql`${t.chargePesewas} >= 0 and ${t.chargePesewas} <= ${t.amountPesewas} - ${t.withheldPesewas} - ${t.splitPesewas}`),
  check('payout_paid_check', sql`${t.status} <> 'paid' or (${t.paidAt} is not null and ${t.reference} is not null)`)
])

/**
 * One stop on a payout (#46): a delivered stop, or what the partner keeps
 * of a late guest cancellation (D9, D84). A booking line is paid once.
 * Copies what the statement shows, so it never changes after the list is built.
 */
export const payoutItem = pgTable('payout_item', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  payoutId: uuid('payout_id').notNull(),
  bookingLineId: uuid('booking_line_id').notNull(),
  /** delivered | late_cancel */
  kind: text('kind').notNull(),
  bookingCode: text('booking_code').notNull(),
  label: text('label').notNull(),
  onDate: date('on_date').notNull(),
  units: integer('units').notNull(),
  unitNetPesewas: integer('unit_net_pesewas').notNull(),
  /** Late cancellations: the share the partner keeps */
  keepsPercent: smallint('keeps_percent').notNull().default(100),
  amountPesewas: integer('amount_pesewas').notNull(),
  /** The line had no rate copied at submit (booked before #46): today's product rate was used */
  rateFromToday: boolean('rate_from_today').notNull().default(false),
  /**
   * A host's own stop only (#730, D328): the part of its price that counts, and the taxes in it, which
   * 82Brands pays. Null on a partner's stop
   */
  grossPesewas: integer('gross_pesewas'),
  taxesPesewas: integer('taxes_pesewas'),
  /** 82Brands' commission on it (#731, D329): the percent set when it was booked, and the amount, already off `amount_pesewas` */
  chargePercent: smallint('charge_percent'),
  chargePesewas: integer('charge_pesewas'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('payout_item_line_unique').on(t.bookingLineId),
  index('payout_item_payout_idx').on(t.payoutId),
  foreignKey({
    name: 'payout_item_payout_same_org_fk',
    columns: [t.payoutId, t.organizationId],
    foreignColumns: [payout.id, payout.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'payout_item_line_same_org_fk',
    columns: [t.bookingLineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('restrict'),
  check('payout_item_kind_check', sql`${t.kind} in ('delivered', 'late_cancel')`),
  check('payout_item_money_check', sql`${t.units} >= 0 and ${t.unitNetPesewas} >= 0 and ${t.amountPesewas} >= 0 and ${t.keepsPercent} between 0 and 100`),
  check('payout_item_charge_check', sql`(${t.chargePercent} is null) = (${t.chargePesewas} is null) and (${t.chargePesewas} is null or (${t.grossPesewas} is not null and ${t.chargePercent} between 0 and 100 and ${t.chargePesewas} >= 0 and ${t.amountPesewas} = ${t.grossPesewas} - ${t.taxesPesewas} - ${t.chargePesewas}))`),
  // A host is never due more than its price less the taxes in it (#730)
  check('payout_item_host_check', sql`(${t.grossPesewas} is null) = (${t.taxesPesewas} is null) and (${t.grossPesewas} is null or (${t.taxesPesewas} >= 0 and ${t.amountPesewas} <= ${t.grossPesewas} - ${t.taxesPesewas}))`)
])

/**
 * A month's subscription a host owes 82Brands (#731, D329): one a month, made
 * once the month is over, at what was set as it began. Taken off the host's
 * own payouts (`host_charge_take`).
 */
export const hostCharge = pgTable('host_charge', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** The month's first day */
  month: date('month').notNull(),
  /** What was charged; kept when some of it is written off */
  amountPesewas: integer('amount_pesewas').notNull(),
  /** Written off by a sys-admin (#806, D371): what no payout had taken for good. Owed = amount − written off */
  writtenOffPesewas: integer('written_off_pesewas').notNull().default(0),
  writtenOffAt: timestamp('written_off_at', { withTimezone: true }),
  writtenOffBy: uuid('written_off_by').references(() => user.id, { onDelete: 'set null' }),
  writeOffReason: text('write_off_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('host_charge_id_org_unique').on(t.id, t.organizationId),
  unique('host_charge_month_unique').on(t.organizationId, t.month),
  check('host_charge_check', sql`${t.amountPesewas} > 0 and extract(day from ${t.month}) = 1`),
  check('host_charge_written_off_check', sql`${t.writtenOffPesewas} >= 0 and ${t.writtenOffPesewas} <= ${t.amountPesewas} and (${t.writtenOffPesewas} = 0) = (${t.writtenOffAt} is null) and (${t.writtenOffPesewas} = 0) = (${t.writeOffReason} is null)`)
])

/**
 * How much of a month a host's payout has taken (#731). Worked out again on
 * every build while the payout is still to pay, and stands once it is sent or
 * paid.
 */
export const hostChargeTake = pgTable('host_charge_take', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  payoutId: uuid('payout_id').notNull(),
  hostChargeId: uuid('host_charge_id').notNull(),
  amountPesewas: integer('amount_pesewas').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('host_charge_take_once_unique').on(t.payoutId, t.hostChargeId),
  index('host_charge_take_charge_idx').on(t.hostChargeId),
  foreignKey({
    name: 'host_charge_take_payout_same_org_fk',
    columns: [t.payoutId, t.organizationId],
    foreignColumns: [payout.id, payout.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'host_charge_take_charge_same_org_fk',
    columns: [t.hostChargeId, t.organizationId],
    foreignColumns: [hostCharge.id, hostCharge.organizationId]
  }).onDelete('restrict'),
  check('host_charge_take_amount_check', sql`${t.amountPesewas} > 0`)
])

/**
 * Where a host is paid for its own stays and experiences (#730, D328): what a
 * partner's profile keeps for a partner (#67, D290). Paystack's code, the
 * network and the last three digits, never a number or a name. The server's
 * alone: no policy, so no one reads the code.
 */
export const hostPayoutAccount = pgTable('host_payout_account', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .unique()
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** The payout gateway's recipient code */
  recipientRef: text('recipient_ref').notNull(),
  /** "MTN ••• 567" */
  hint: text('hint').notNull(),
  /** When it was last set, and from when it can be paid: a change by the host itself waits (System → Payments, D290) */
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull(),
  usableFrom: timestamp('usable_from', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
})

/**
 * A partner's share of one guest payment, split to its Paystack subaccount
 * at checkout (#67, D290): one row per payment and stop, made before Paystack
 * is asked. It counts as money the partner has only once Paystack's own record
 * of the payment shows the share (`settled`).
 */
export const paymentSplit = pgTable('payment_split', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host whose booking it is */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  paymentId: uuid('payment_id').notNull(),
  bookingLineId: uuid('booking_line_id').notNull(),
  partnerOrganizationId: uuid('partner_organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** Paystack's subaccount code the share went to, as it was then */
  subaccountRef: text('subaccount_ref').notNull(),
  /** The share sent: units × rate, less the withholding tax worked out that day */
  amountPesewas: integer('amount_pesewas').notNull(),
  /** pending (the guest hasn't paid) | settled (Paystack's record shows it) | unclear (paid, but the record doesn't show it: a person checks) | not_made (checked: no split) | returned (the partner or Paystack gave it back) */
  status: text('status').notNull().default('pending'),
  /** What Paystack's record said, or why a person settled it; no personal data */
  note: text('note'),
  settledAt: timestamp('settled_at', { withTimezone: true }),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('payment_split_id_org_unique').on(t.id, t.organizationId),
  unique('payment_split_payment_line_unique').on(t.paymentId, t.bookingLineId),
  index('payment_split_line_idx').on(t.bookingLineId),
  index('payment_split_partner_idx').on(t.organizationId, t.partnerOrganizationId),
  foreignKey({
    name: 'payment_split_payment_same_org_fk',
    columns: [t.paymentId, t.organizationId],
    foreignColumns: [payment.id, payment.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'payment_split_line_same_org_fk',
    columns: [t.bookingLineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('restrict'),
  check('payment_split_amount_check', sql`${t.amountPesewas} > 0`),
  check('payment_split_status_check', sql`${t.status} in ('pending', 'settled', 'unclear', 'not_made', 'returned')`)
])

/**
 * How much of a settled split a payout has counted as already paid (#67,
 * D290). A payout's rows are worked out again on every build while it is
 * owed, and stand once it is sent or paid.
 */
export const payoutCredit = pgTable('payout_credit', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  payoutId: uuid('payout_id').notNull(),
  paymentSplitId: uuid('payment_split_id').notNull(),
  amountPesewas: integer('amount_pesewas').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('payout_credit_once_unique').on(t.payoutId, t.paymentSplitId),
  index('payout_credit_split_idx').on(t.paymentSplitId),
  foreignKey({
    name: 'payout_credit_payout_same_org_fk',
    columns: [t.payoutId, t.organizationId],
    foreignColumns: [payout.id, payout.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'payout_credit_split_same_org_fk',
    columns: [t.paymentSplitId, t.organizationId],
    foreignColumns: [paymentSplit.id, paymentSplit.organizationId]
  }).onDelete('restrict'),
  check('payout_credit_amount_check', sql`${t.amountPesewas} > 0`)
])

/**
 * Staff notes on a booking (#379, D147): host staff only, never shown to the
 * guest, never card or ID numbers (refused on save). Kept with who wrote it;
 * forgetting the guest (D125) clears the words, never the row.
 */
export const bookingNote = pgTable('booking_note', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  authorId: uuid('author_id').references(() => user.id, { onDelete: 'set null' }),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('booking_note_booking_idx').on(t.bookingId, t.createdAt),
  foreignKey({
    name: 'booking_note_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  check('booking_note_body_check', sql`char_length(${t.body}) between 1 and 1000`)
])

/**
 * The trip on the day (#132, D204 to D207): every status tap, by a partner
 * (On my way with the minutes they said, Here, Picked up; Guests arrived,
 * Boarding, Back) or by the guest (checked in, by a tap or the phone
 * noticing within 300 m). Never changed: an undo is a row that names the
 * tap it takes back. No location is ever stored (D206). The host's members
 * read; the server writes after its own checks.
 */
export const tripEvent = pgTable('trip_event', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  bookingLineId: uuid('booking_line_id').notNull(),
  /** on_my_way | here | picked_up | guests_arrived | boarding | back | checked_in | undone */
  kind: text('kind').notNull(),
  /** The minutes a driver said with On my way: 10, 20, 30, 40 or 60 */
  minutes: smallint('minutes'),
  /** For undone: the tap it takes back */
  undoes: uuid('undoes'),
  /** partner | guest */
  source: text('source').notNull(),
  /** For checked_in: tap | noticed (the phone was within 300 m; the position never left it) */
  how: text('how'),
  /** The partner's user who tapped; null for the guest */
  byUserId: uuid('by_user_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('trip_event_booking_idx').on(t.bookingId, t.createdAt),
  index('trip_event_line_idx').on(t.bookingLineId, t.createdAt),
  foreignKey({
    name: 'trip_event_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  foreignKey({
    name: 'trip_event_line_same_org_fk',
    columns: [t.bookingLineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('cascade'),
  check('trip_event_kind_check', sql`${t.kind} in ('on_my_way', 'here', 'picked_up', 'guests_arrived', 'boarding', 'back', 'checked_in', 'undone')`),
  check('trip_event_source_check', sql`${t.source} in ('partner', 'guest')`),
  check('trip_event_minutes_check', sql`(${t.kind} = 'on_my_way') = (${t.minutes} is not null) and (${t.minutes} is null or ${t.minutes} in (10, 20, 30, 40, 60))`),
  check('trip_event_undoes_check', sql`(${t.kind} = 'undone') = (${t.undoes} is not null)`),
  check('trip_event_how_check', sql`(${t.kind} = 'checked_in') = (${t.how} is not null) and (${t.how} is null or ${t.how} in ('tap', 'noticed'))`)
])

/**
 * Share my trip (#132, D207): a link family opens with no sign-in. Only the
 * token's hash is kept. One link at a time per booking; stopping it and
 * sharing again makes a new one. It ends at the end of the day after the
 * trip's last day. Locked to the server: no tenant policy.
 */
export const tripShare = pgTable('trip_share', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  /** sha256 of the token, base64url */
  tokenHash: text('token_hash').notNull().unique(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  stoppedAt: timestamp('stopped_at', { withTimezone: true }),
  /** How many times the link was opened (not people: nothing identifies them) */
  opened: integer('opened').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('trip_share_one_open_idx').on(t.bookingId).where(sql`${t.stoppedAt} is null`),
  foreignKey({
    name: 'trip_share_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('cascade'),
  check('trip_share_opened_check', sql`${t.opened} >= 0`)
])

/**
 * Each time a transfer's partner saw the lead guest's name and phone, inside
 * the window from 2 hours before the pick-up to 2 hours after (#132, D205).
 * Who, which stop, when; never the number. The host's members read.
 */
export const tripContactView = pgTable('trip_contact_view', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingLineId: uuid('booking_line_id').notNull(),
  partnerOrganizationId: uuid('partner_organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('trip_contact_view_line_idx').on(t.bookingLineId, t.createdAt),
  foreignKey({
    name: 'trip_contact_view_line_same_org_fk',
    columns: [t.bookingLineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('cascade')
])

/** What an invoice says, copied when it is issued (D224): it never changes after, whatever happens to the booking */
export interface InvoiceContent {
  seller: { name: string, tin: string | null }
  buyer: { name: string, address: string | null, tin: string | null }
  /** The company's purchase-order number, if they gave one */
  po: string | null
  booking: { code: string, occasion: string, date: string, nights: number | null, guests: number }
  lines: Array<{ label: string, date: string, units: number | null, unitLabel: string | null, amountPesewas: number, netPesewas: number, taxes: Array<{ label: string, rateBp: number, amountPesewas: number }> }>
  discountPesewas: number
  totalPesewas: number
  netPesewas: number
  taxes: Array<{ label: string, rateBp: number, amountPesewas: number }>
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  /** The quote's last day, while it is a quote */
  payBy: string | null
  terms: string | null
  /** An invoice for a company's share of a team trip (#614, D253): whose share and what it leaves out */
  note?: string | null
  /** The payer whose share this bills (1, the company, on a team trip split by its budget); absent: the whole booking */
  share?: { payer: number } | null
  /** The cancellation charge of a booking on credit (#632, D287), not the trip */
  cancellation?: true
}

/**
 * An invoice (#63, D224): 82Brands, the seller (D24), bills a company for a
 * booking. Numbered INV-<year>-<4 digits> in one series across every host,
 * without gaps, under a lock. Issued, never edited: a booking whose total
 * changes gets a new invoice and the old one is void, naming it. Paid is
 * read from the booking's payments, never stored here.
 */
export const invoice = pgTable('invoice', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host the booking belongs to */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  accountId: uuid('account_id').notNull(),
  year: smallint('year').notNull(),
  seq: integer('seq').notNull(),
  /** INV-2027-0001 */
  number: text('number').notNull().unique(),
  /** issued | void */
  status: text('status').notNull().default('issued'),
  content: jsonb('content').$type<InvoiceContent>().notNull(),
  totalPesewas: integer('total_pesewas').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
  issuedBy: uuid('issued_by').references(() => user.id, { onDelete: 'set null' }),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedBy: uuid('voided_by').references(() => user.id, { onDelete: 'set null' }),
  voidReason: text('void_reason'),
  /** The invoice that took its place, when it was replaced */
  replacedBy: text('replaced_by'),
  /** Emailed to the company's billing email from the app (#584, D255): when last, and how many times */
  lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
  sentCount: integer('sent_count').notNull().default(0),
  /** What became of the last email: sent, or held in the outbox (D255; its own state since #1037, D427) */
  lastSendResult: text('last_send_result')
}, t => [
  unique('invoice_year_seq_unique').on(t.year, t.seq),
  foreignKey({
    name: 'invoice_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'invoice_account_same_org_fk',
    columns: [t.accountId, t.organizationId],
    foreignColumns: [corporateAccount.id, corporateAccount.organizationId]
  }).onDelete('restrict'),
  // One invoice in force per booking
  uniqueIndex('invoice_one_issued_idx').on(t.bookingId).where(sql`${t.status} = 'issued'`),
  index('invoice_account_idx').on(t.accountId, t.issuedAt),
  check('invoice_status_check', sql`${t.status} in ('issued', 'void') and (${t.status} = 'issued') = (${t.voidedAt} is null)`),
  check('invoice_number_check', sql`${t.number} ~ '^INV-[0-9]{4}-[0-9]{4,}$' and ${t.seq} >= 1`),
  check('invoice_total_check', sql`${t.totalPesewas} > 0`),
  check('invoice_void_reason_check', sql`${t.status} = 'issued' or char_length(coalesce(${t.voidReason}, '')) between 3 and 300`)
])

/** One supplier whose places a weather change touches (#590, D261): the stop's partner, the stay's, or the swap's */
export interface WeatherChangeSupplier {
  organizationId: string
  /** stop: the stop on the next day; stay: one more night; swap: the indoor stop instead */
  role: 'stop' | 'stay' | 'swap'
  name: string
  answer: 'yes' | 'no' | null
  answeredAt: string | null
  /** partner: on their Home; staff: recorded on the booking for a partner with no login, or the host's own */
  by: 'partner' | 'staff' | null
}

/** Something the guest is told about a weather change, once per channel (`told`, keyed by `key`) */
export interface WeatherChangeEvent { key: string, kind: 'asked' | 'answer' | 'declined' | 'held' | 'applied' | 'ended' | 'refund_sent', at: string, /** ended because another stop's change had added its night (#901, D397); `ended_reason` is then full */ why?: 'night_added', supplier?: string, answer?: 'yes' | 'no' }

/**
 * One payer's part of a dearer change on a booking paid in shares (#642,
 * D288), when each pays theirs: set on the last yes. `paymentId` once the
 * server verified a payment for it; `paidById` when the organiser paid it
 * for them.
 */
export interface WeatherChangePart { payerId: string, number: number, payPesewas: number, paymentId: string | null, paidById?: string }
/** What a cheaper change sends back of one payment of a booking paid in shares (#642, D288): each payer's own money, by what they paid above their new share */
export interface WeatherChangeBack { payerId: string, paymentId: string, amountPesewas: number }

/**
 * A weather change the guest asked for (#590, D261): an outdoor stop moved to
 * the next day (with one more night at the stay on a trip's last day) or
 * swapped for an indoor stop of the same host. Priced by the server when
 * asked; every supplier whose places change says yes before anything is
 * held; on the last yes the new places are held, and the change applies at
 * once when nothing is owed, or once the server has verified the payment of
 * the difference before `hold_until`. Money owed back is sent by the host's
 * owners and admins with two-step sign-in (D104). One open change per stop.
 */
export const weatherChange = pgTable('weather_change', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The booking's host (D24) */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  /** The weather-hit stop */
  lineId: uuid('line_id').notNull(),
  /** next_day | swap */
  kind: text('kind').notNull(),
  /** asked | declined (a supplier said no) | held (every yes in; the difference to pay) | applied | ended */
  status: text('status').notNull().default('asked'),
  /** unpaid (not paid by hold_until) | full (the places went before the last yes) | booking_ended | day_started */
  endedReason: text('ended_reason'),
  fromDate: date('from_date').notNull(),
  fromTime: text('from_time').notNull(),
  toDate: date('to_date').notNull(),
  toTime: text('to_time').notNull(),
  /** The stop's day of the trip after the change */
  toDay: smallint('to_day').notNull(),
  /** On a trip's last day: the stay gets one more night, and the trip ends a day later */
  extraNight: boolean('extra_night').notNull().default(false),
  /** The stay that gets it; the first of them for a group in several, which are all in `priced.nights` (#914) */
  stayLineId: uuid('stay_line_id'),
  swapProductId: uuid('swap_product_id'),
  swapProductSlug: text('swap_product_slug'),
  swapLabel: text('swap_label'),
  /** Places the stop takes */
  quantity: integer('quantity').notNull(),
  /** Priced by the server when asked (D35, D39): what's added, and for a swap what the dropped stop's terms return */
  addedPesewas: integer('added_pesewas').notNull(),
  refundPesewas: integer('refund_pesewas').notNull().default(0),
  differencePesewas: integer('difference_pesewas').notNull(),
  totalBeforePesewas: integer('total_before_pesewas').notNull(),
  totalAfterPesewas: integer('total_after_pesewas').notNull(),
  /** On the last yes: what the guest pays to keep it, or what goes back to them (at most one is above 0) */
  payPesewas: integer('pay_pesewas').notNull().default(0),
  backPesewas: integer('back_pesewas').notNull().default(0),
  /** The new lines' prices, partners' rates and terms, as the quote engine gave them when asked */
  priced: jsonb('priced').$type<Record<string, unknown>>().notNull(),
  suppliers: jsonb('suppliers').$type<WeatherChangeSupplier[]>().notNull(),
  /** System → Weather's rules when it was asked (D267, D268): the deadline, the swap's refund and late payments follow them; null (asked before them) means the defaults */
  rules: jsonb('rules').$type<Record<string, number | string>>(),
  askedAt: timestamp('asked_at', { withTimezone: true }).defaultNow().notNull(),
  /** Set once nothing is left to try in telling the suppliers (or staff for them) of the ask (#949, D398) */
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  /** The last answer */
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  /** Held for the guest until then: the earlier of 24 hours after the last yes and 2 hours before the new stop starts */
  holdUntil: timestamp('hold_until', { withTimezone: true }),
  appliedAt: timestamp('applied_at', { withTimezone: true }),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  /** The payment that paid the difference and applied it; any other successful payment for this change is refunded */
  appliedPaymentId: uuid('applied_payment_id'),
  /** Booking paid in shares and each pays their part (#642, D288): the parts, set on the last yes. A part's payment is held (`payment.refund_held_at`) until every part is in. Null when one person pays */
  parts: jsonb('parts').$type<WeatherChangePart[]>(),
  /** Booking paid in shares (#642, D288): what goes back of whose payment, set when it applied. Null on any other booking */
  backs: jsonb('backs').$type<WeatherChangeBack[]>(),
  /** Money owed back, sent by an owner or admin with two-step sign-in (D104) */
  refundSentAt: timestamp('refund_sent_at', { withTimezone: true }),
  refundSentBy: uuid('refund_sent_by').references(() => user.id, { onDelete: 'set null' }),
  /** What the guest is told, in order; `told` keeps each one's channels (email, sms: sent | held | no_address | not_configured | failed | sending; whatsapp: sent | held, #817, D349). Its suppliers' too (#839, D361): `suppliers:<applied|ended>` the round (email: sending | done | failed | gave_up after a day, #949, its last try `at`, its first `since`), `supplier:<applied|ended>:<role>` each one's outcome */
  events: jsonb('events').$type<WeatherChangeEvent[]>().notNull().default(sql`'[]'::jsonb`),
  told: jsonb('told').$type<Record<string, Record<string, string>>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({
    name: 'weather_change_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'weather_change_line_same_org_fk',
    columns: [t.lineId, t.organizationId],
    foreignColumns: [bookingLine.id, bookingLine.organizationId]
  }).onDelete('restrict'),
  index('weather_change_booking_idx').on(t.bookingId),
  // One change ask per stop at a time (D261)
  uniqueIndex('weather_change_open_line_idx').on(t.lineId).where(sql`${t.status} in ('asked', 'held')`),
  index('weather_change_held_idx').on(t.holdUntil).where(sql`${t.status} = 'held'`),
  check('weather_change_kind_check', sql`${t.kind} in ('next_day', 'swap')`),
  check('weather_change_status_check', sql`${t.status} in ('asked', 'declined', 'held', 'applied', 'ended')`),
  check('weather_change_ended_check', sql`${t.endedReason} is null or ${t.endedReason} in ('unpaid', 'full', 'booking_ended', 'day_started')`),
  check('weather_change_time_check', sql`${t.fromTime} ~ '^[0-2][0-9]:[0-5][0-9]$' and ${t.toTime} ~ '^[0-2][0-9]:[0-5][0-9]$'`),
  check('weather_change_swap_check', sql`(${t.kind} = 'swap') = (${t.swapProductId} is not null) and (${t.extraNight} = (${t.stayLineId} is not null)) and not (${t.kind} = 'swap' and ${t.extraNight})`),
  check('weather_change_money_check', sql`${t.addedPesewas} >= 0 and ${t.refundPesewas} >= 0 and ${t.payPesewas} >= 0 and ${t.backPesewas} >= 0 and not (${t.payPesewas} > 0 and ${t.backPesewas} > 0) and ${t.quantity} > 0`)
])

/**
 * A bank transfer for a booking on credit (#583, D254): recorded by a
 * sys-admin with two-step sign-in who has seen it in 82Brands' account,
 * never by the browser or a host. Counts towards what the booking has
 * received until reversed (kept, with the reason). Never refunded through
 * the app.
 */
export const bankTransfer = pgTable('bank_transfer', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host the booking belongs to */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  amountPesewas: integer('amount_pesewas').notNull(),
  /** in: from the company; out: 82Brands paid it back after a cancellation (#632, D287) */
  direction: text('direction').notNull().default('in'),
  /** The day it reached the account, or left it when it was paid back */
  receivedOn: date('received_on').notNull(),
  /** The bank's reference for it */
  bankReference: text('bank_reference').notNull(),
  /** received | reversed */
  status: text('status').notNull().default('received'),
  recordedBy: uuid('recorded_by').references(() => user.id, { onDelete: 'set null' }),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  reversedBy: uuid('reversed_by').references(() => user.id, { onDelete: 'set null' }),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  reverseReason: text('reverse_reason')
}, t => [
  foreignKey({
    name: 'bank_transfer_booking_same_org_fk',
    columns: [t.bookingId, t.organizationId],
    foreignColumns: [booking.id, booking.organizationId]
  }).onDelete('restrict'),
  index('bank_transfer_booking_idx').on(t.bookingId),
  check('bank_transfer_direction_check', sql`${t.direction} in ('in', 'out')`),
  check('bank_transfer_amount_check', sql`${t.amountPesewas} > 0 and ${t.amountPesewas} <= 100000000`),
  check('bank_transfer_status_check', sql`${t.status} in ('received', 'reversed') and (${t.status} = 'reversed') = (${t.reversedAt} is not null)`),
  check('bank_transfer_text_check', sql`char_length(${t.bankReference}) between 3 and 40 and coalesce(char_length(${t.reverseReason}), 0) <= 300`)
])
