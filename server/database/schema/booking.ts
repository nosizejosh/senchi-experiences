/**
 * @fileoverview Booking schema (slice 3, #35)
 *
 * A booking belongs to the host that sells it (D24): organization_id is the
 * host, each line names the organisation that supplies it. Holds keep slot
 * space for 15 minutes while the guest pays. Free space on a slot is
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
  uuid
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { product, slot, theme } from './catalogue'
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
  /** When the holds run out if nothing is paid */
  holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
  /** The organiser: who the booking's messages go to. Never logged */
  contactName: text('contact_name').notNull(),
  contactPhone: text('contact_phone'),
  contactEmail: text('contact_email'),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }).notNull(),
  /** guest | admin (a signed-in sys-admin testing before booking opens) | agent (#119) */
  createdVia: text('created_via').notNull().default('guest'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('booking_id_org_unique').on(t.id, t.organizationId),
  index('booking_status_hold_idx').on(t.status, t.holdExpiresAt),
  check('booking_status_check', sql`${t.status} in ('requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed', 'cancelled', 'refunded', 'expired')`),
  check('booking_money_check', sql`coalesce(${t.totalPesewas}, 0) >= 0 and coalesce(${t.depositPesewas}, 0) >= 0 and coalesce(${t.balancePesewas}, 0) >= 0`),
  check('booking_guests_check', sql`${t.guests} between 1 and 200 and (${t.nights} is null or ${t.nights} between 1 and 30)`),
  check('booking_contact_check', sql`${t.contactPhone} is not null or ${t.contactEmail} is not null`),
  check('booking_created_via_check', sql`${t.createdVia} in ('guest', 'admin', 'agent')`),
  // Awaiting payment always has a total and a deadline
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
  /** 'HH:MM' of the departure held, '' for all day or none */
  startTime: text('start_time').notNull().default(''),
  units: integer('units'),
  unitLabel: text('unit_label'),
  unitPricePesewas: integer('unit_price_pesewas'),
  amountPesewas: integer('amount_pesewas'),
  /** held (space kept) | requested (the partner confirms) | to_price (quote path) | accepted | declined | cancelled */
  status: text('status').notNull(),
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
  check('booking_line_status_check', sql`${t.status} in ('held', 'requested', 'to_price', 'accepted', 'declined', 'cancelled')`),
  check('booking_line_mode_check', sql`${t.bookingMode} in ('instant', 'on_request', 'quote')`),
  check('booking_line_money_check', sql`coalesce(${t.unitPricePesewas}, 0) >= 0 and coalesce(${t.amountPesewas}, 0) >= 0 and coalesce(${t.units}, 0) >= 0`)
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
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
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
