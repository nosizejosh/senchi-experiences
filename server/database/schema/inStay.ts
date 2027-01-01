/**
 * @fileoverview In-stay ordering and the host app (#66, D309 to D312)
 *
 * A QR card in each flat opens a menu; a guest staying there orders and pays,
 * and the order becomes lines on their booking once Paystack has confirmed
 * the money. The host taps each item along (seen, on its way, done), with or
 * without signal. Everything belongs to the host (D24): RLS on, its members
 * read, only the server writes. All money is integer pesewas.
 * docs/code/62-in-stay.md
 */
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization, type CancellationTier } from './organization'
import { product, type RefundTier } from './catalogue'
import { booking, bookingLine } from './booking'

/** A flat's QR card (D309): `code` is in the address /in/<code>; a new code stops the old card at once */
export const stayUnit = pgTable('stay_unit', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** The stay this flat is sold as */
  productId: uuid('product_id').notNull(),
  /** What the card and the host app call it, e.g. F2 */
  label: text('label').notNull(),
  code: text('code').notNull().unique(),
  codeChangedAt: timestamp('code_changed_at', { withTimezone: true }).defaultNow().notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('stay_unit_id_org_unique').on(t.id, t.organizationId),
  uniqueIndex('stay_unit_product_idx').on(t.productId),
  foreignKey({ name: 'stay_unit_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('restrict'),
  check('stay_unit_label_check', sql`char_length(${t.label}) between 1 and 12`),
  check('stay_unit_code_check', sql`${t.code} ~ '^[A-HJ-NP-Z2-9]{12}$'`)
])

/**
 * One order (D310): priced by the server, paid by itself on top of the stay.
 * awaiting_payment (places held until hold_until) | paid (its items are lines
 * on the booking) | ended (not paid in time, or its places went).
 */
export const stayOrder = pgTable('stay_order', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  unitId: uuid('unit_id').notNull(),
  /** The phone's UUID for this order: a retry returns the same one */
  idempotencyKey: uuid('idempotency_key').notNull().unique(),
  requestHash: text('request_hash').notNull(),
  status: text('status').notNull().default('awaiting_payment'),
  /** unpaid | full | replaced (they ordered again before paying) | booking_ended */
  endedReason: text('ended_reason'),
  totalPesewas: integer('total_pesewas').notNull(),
  /** The guest's words for the cook or the host. Cleared when the guest is forgotten (D125); never logged */
  note: text('note'),
  holdUntil: timestamp('hold_until', { withTimezone: true }).notNull(),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  /** The payment that paid it; any other successful payment for it goes back. On a company's credit there is none, so it names the order itself */
  appliedPaymentId: uuid('applied_payment_id'),
  /** On a stay a company pays for on credit (#723, D336): nothing was paid; it is in the booking's own total and on the company's invoice */
  onCredit: boolean('on_credit').notNull().default(false),
  /** Hours before its time that a guest may still move or cancel a thing in it (#724, D338), as the host's rules were when it was placed. Null: not offered */
  changeHours: smallint('change_hours'),
  /** When the host's phones were told; once */
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  /** When the host's owners and admins were emailed that nobody had seen it; once */
  lateToldAt: timestamp('late_told_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('stay_order_id_org_unique').on(t.id, t.organizationId),
  foreignKey({ name: 'stay_order_booking_same_org_fk', columns: [t.bookingId, t.organizationId], foreignColumns: [booking.id, booking.organizationId] }).onDelete('restrict'),
  foreignKey({ name: 'stay_order_unit_same_org_fk', columns: [t.unitId, t.organizationId], foreignColumns: [stayUnit.id, stayUnit.organizationId] }).onDelete('restrict'),
  index('stay_order_booking_idx').on(t.bookingId),
  index('stay_order_waiting_idx').on(t.holdUntil).where(sql`${t.status} = 'awaiting_payment'`),
  check('stay_order_status_check', sql`${t.status} in ('awaiting_payment', 'paid', 'ended') and (${t.status} = 'ended') = (${t.endedReason} is not null)`),
  check('stay_order_ended_check', sql`${t.endedReason} is null or ${t.endedReason} in ('unpaid', 'full', 'replaced', 'booking_ended')`),
  check('stay_order_paid_check', sql`(${t.status} = 'paid') = (${t.appliedPaymentId} is not null)`),
  check('stay_order_credit_check', sql`not ${t.onCredit} or ${t.appliedPaymentId} = ${t.id}`),
  check('stay_order_change_hours_check', sql`${t.changeHours} is null or ${t.changeHours} between 0 and 72`),
  check('stay_order_money_check', sql`${t.totalPesewas} > 0`),
  check('stay_order_note_check', sql`char_length(coalesce(${t.note}, '')) <= 300`)
])

/** One thing in an order, priced when ordered; the host moves it along: waiting (not paid) | new | seen | on_way | done | cant (the host can't do it: it goes back in full) */
export const stayOrderItem = pgTable('stay_order_item', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  orderId: uuid('order_id').notNull(),
  bookingId: uuid('booking_id').notNull(),
  productId: uuid('product_id').notNull(),
  supplierOrganizationId: uuid('supplier_organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  productSlug: text('product_slug').notNull(),
  label: text('label').notNull(),
  priceBasis: text('price_basis').notNull(),
  onDate: date('on_date').notNull(),
  /** 'HH:MM', or '' for any time that day */
  startTime: text('start_time').notNull().default(''),
  /** People it's for */
  people: integer('people').notNull(),
  units: integer('units').notNull(),
  unitLabel: text('unit_label').notNull(),
  unitPricePesewas: integer('unit_price_pesewas').notNull(),
  amountPesewas: integer('amount_pesewas').notNull(),
  unitNetPesewas: integer('unit_net_pesewas'),
  partnerTerms: jsonb('partner_terms').$type<CancellationTier[]>(),
  refundTiers: jsonb('refund_tiers').$type<RefundTier[]>(),
  /** The booking's line it became once paid */
  bookingLineId: uuid('booking_line_id'),
  status: text('status').notNull().default('waiting'),
  /** When the host tapped it, by the phone's clock (kept between paid and received) */
  statusAt: timestamp('status_at', { withTimezone: true }),
  /** Why the host can't: cook | time | stock | other */
  cantReason: text('cant_reason'),
  /** Its money going back (D312): the refund's row once an owner or admin sent it */
  refundId: uuid('refund_id'),
  /** The guest cancelled it themselves (#724, D338): `cant` with reason `other`, and never the host's no */
  guestCancelledAt: timestamp('guest_cancelled_at', { withTimezone: true }),
  /** The guest last moved it to another time (#724, D338): the host has it as new from here, and a tap made before this is too late */
  movedAt: timestamp('moved_at', { withTimezone: true }),
  /** The stay moved to days this isn't offered on (#793, D366): `cant` with reason `other`, and never the host's no */
  stayMovedAt: timestamp('stay_moved_at', { withTimezone: true }),
  /**
   * What still has to be said of its last change (#1155), written with the
   * change itself and cleared once said: to the partner who was told to come
   * (moved | stay_moved | off) and to the host's phones (moved | cancelled |
   * stay_moved). A newer change takes the older one's place
   */
  tellPartner: text('tell_partner'),
  tellHost: text('tell_host'),
  /** When that change was made: which one a message is about */
  changedAt: timestamp('changed_at', { withTimezone: true }),
  /** When its partner would come, by what it last heard: the time before the first change still unsaid */
  toldFor: timestamp('told_for', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('stay_order_item_id_org_unique').on(t.id, t.organizationId),
  foreignKey({ name: 'stay_order_item_order_same_org_fk', columns: [t.orderId, t.organizationId], foreignColumns: [stayOrder.id, stayOrder.organizationId] }).onDelete('restrict'),
  foreignKey({ name: 'stay_order_item_line_same_org_fk', columns: [t.bookingLineId, t.organizationId], foreignColumns: [bookingLine.id, bookingLine.organizationId] }).onDelete('restrict'),
  foreignKey({ name: 'stay_order_item_product_same_org_fk', columns: [t.productId, t.organizationId], foreignColumns: [product.id, product.organizationId] }).onDelete('restrict'),
  index('stay_order_item_order_idx').on(t.orderId),
  index('stay_order_item_day_idx').on(t.organizationId, t.onDate),
  index('stay_order_item_tell_idx').on(t.changedAt).where(sql`${t.tellPartner} is not null or ${t.tellHost} is not null`),
  check('stay_order_item_status_check', sql`${t.status} in ('waiting', 'new', 'seen', 'on_way', 'done', 'cant')`),
  check('stay_order_item_cant_check', sql`(${t.status} = 'cant') = (${t.cantReason} is not null) and (${t.cantReason} is null or ${t.cantReason} in ('cook', 'time', 'stock', 'other')) and (${t.refundId} is null or ${t.status} = 'cant')`),
  check('stay_order_item_guest_cancel_check', sql`${t.guestCancelledAt} is null or ${t.status} = 'cant'`),
  check('stay_order_item_stay_moved_check', sql`${t.stayMovedAt} is null or (${t.status} = 'cant' and ${t.guestCancelledAt} is null)`),
  check('stay_order_item_tell_check', sql`coalesce(${t.tellPartner} in ('moved', 'stay_moved', 'off'), true) and coalesce(${t.tellHost} in ('moved', 'cancelled', 'stay_moved'), true) and ((${t.tellPartner} is null and ${t.tellHost} is null) or (${t.changedAt} is not null and ${t.toldFor} is not null))`),
  check('stay_order_item_money_check', sql`${t.amountPesewas} > 0 and ${t.unitPricePesewas} > 0 and ${t.units} > 0 and ${t.people} > 0`),
  check('stay_order_item_time_check', sql`${t.startTime} = '' or ${t.startTime} ~ '^[0-2][0-9]:[0-5][0-9]$'`)
])

/**
 * Every tap on the host app (D311), by the phone's own id, so one sent twice
 * counts once. `result`: applied, or too_late (it changed meanwhile: kept,
 * never shown to the guest). Rows are never changed.
 */
export const stayTap = pgTable('stay_tap', {
  /** Made by the phone */
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  /** An order's item, or the stay's line for arrived and left */
  itemId: uuid('item_id'),
  lineId: uuid('line_id'),
  kind: text('kind').notNull(),
  /** By the phone's clock, kept inside what is possible */
  tappedAt: timestamp('tapped_at', { withTimezone: true }).notNull(),
  result: text('result').notNull(),
  byUserId: uuid('by_user_id').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  foreignKey({ name: 'stay_tap_booking_same_org_fk', columns: [t.bookingId, t.organizationId], foreignColumns: [booking.id, booking.organizationId] }).onDelete('restrict'),
  foreignKey({ name: 'stay_tap_item_same_org_fk', columns: [t.itemId, t.organizationId], foreignColumns: [stayOrderItem.id, stayOrderItem.organizationId] }).onDelete('restrict'),
  foreignKey({ name: 'stay_tap_line_same_org_fk', columns: [t.lineId, t.organizationId], foreignColumns: [bookingLine.id, bookingLine.organizationId] }).onDelete('restrict'),
  index('stay_tap_line_idx').on(t.lineId),
  index('stay_tap_item_idx').on(t.itemId),
  check('stay_tap_kind_check', sql`(${t.kind} in ('seen', 'on_way', 'done', 'cant') and ${t.itemId} is not null and ${t.lineId} is null) or (${t.kind} in ('arrived', 'left') and ${t.lineId} is not null and ${t.itemId} is null)`),
  check('stay_tap_result_check', sql`${t.result} in ('applied', 'too_late')`)
])

/** A host phone told of new orders by web push (D311, D149's pattern): one per person and phone; address and keys are cleared when it ends */
export const hostPush = pgTable('host_push', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  /** gone (the push service) | off (the person) | left (no longer a member) */
  endedWhy: text('ended_why'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('host_push_live_idx').on(t.organizationId, t.endpoint).where(sql`${t.endedAt} is null`),
  index('host_push_user_idx').on(t.userId),
  check('host_push_ended_check', sql`(${t.endedAt} is null) = (${t.endedWhy} is null) and (${t.endedWhy} is null or ${t.endedWhy} in ('gone', 'off', 'left'))`)
])
