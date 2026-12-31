/**
 * @fileoverview Gift cards, referral and affiliate codes (#62, D170, D171).
 *
 * A gift card is money 82Brands holds (D170): a platform table (82Brands
 * sells it, D24), RLS on with no policies, written only by the server.
 * Its code is a bearer secret: never logged; staff see only `code_last4`.
 * Every movement of its balance is a row in `gift_card_entry`, written in
 * the same transaction as the balance, under a lock on the card.
 *
 * Settings live in `platform_setting` (key `codes`); every change is a row in
 * `setting_change`. Affiliates and their earnings are platform tables too.
 * All money is integer pesewas. See docs/code/45-gift-cards-and-codes.md.
 */
import { sql } from 'drizzle-orm'
import { bigint, boolean, check, date, index, integer, jsonb, pgTable, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { payout } from './booking'

/** Every change to a dashboard setting (D170, D171): who, when, why, before and after */
export const settingChange = pgTable('setting_change', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  key: text('key').notNull(),
  before: jsonb('before'),
  after: jsonb('after').notNull(),
  reason: text('reason').notNull(),
  changedBy: uuid('changed_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('setting_change_key_idx').on(t.key, t.createdAt)
])

/** A gift card (D170). Pending until Paystack confirms the purchase; then it has a code */
export const giftCard = pgTable('gift_card', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** `SNX-XXXX-XXXX-XXXX`, set when the card is issued; a bearer secret, never logged */
  code: text('code').unique(),
  codeLast4: text('code_last4'),
  /** pending | active | frozen | refunding | refunded | failed */
  status: text('status').notNull().default('pending'),
  /** sale (bought on /gift) | referral (a referrer's reward, D171) */
  source: text('source').notNull().default('sale'),
  amountPesewas: integer('amount_pesewas').notNull(),
  balancePesewas: integer('balance_pesewas').notNull().default(0),
  /** Taxed at the sale (#549, D215, a setting): the card's price split into the amount before taxes and each tax */
  taxBreakdown: jsonb('tax_breakdown').$type<Record<string, unknown>>(),
  /** Terms copied from the settings when the card was made: they never change with the settings (D170) */
  validUntil: date('valid_until').notNull(),
  refundUntil: date('refund_until'),
  extendDays: smallint('extend_days').notNull(),
  /** Hosts it can pay; null means every host */
  hostIds: jsonb('host_ids').$type<string[] | null>(),
  recipientName: text('recipient_name'),
  note: text('note'),
  fromName: text('from_name'),
  /** Where the card is sent: the buyer's email or Ghana mobile (guest data: never logged) */
  sendTo: text('send_to'),
  /** Paystack purchase: `GC-<8 chars>-<attempt>` */
  purchaseReference: text('purchase_reference').unique(),
  purchaseAttempt: smallint('purchase_attempt').notNull().default(1),
  authorizationUrl: text('authorization_url'),
  paystackTransactionId: bigint('paystack_transaction_id', { mode: 'number' }),
  buyerRefundPaystackId: bigint('buyer_refund_paystack_id', { mode: 'number' }).unique(),
  /** The referral code whose reward this card is (D171) */
  referralCode: text('referral_code'),
  issuedAt: timestamp('issued_at', { withTimezone: true }),
  frozenAt: timestamp('frozen_at', { withTimezone: true }),
  frozenReason: text('frozen_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('gift_card_status_check', sql`${t.status} in ('pending', 'active', 'frozen', 'refunding', 'refunded', 'failed', 'mismatch')`),
  check('gift_card_source_check', sql`${t.source} in ('sale', 'referral')`),
  check('gift_card_money_check', sql`${t.amountPesewas} > 0 and ${t.balancePesewas} >= 0 and ${t.balancePesewas} <= ${t.amountPesewas}`),
  check('gift_card_code_check', sql`${t.code} is null or ${t.code} ~ '^SNX-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$'`),
  index('gift_card_send_to_idx').on(t.sendTo, t.createdAt)
])

/** Every movement of a card's balance (D170), written with the balance under the card's lock */
export const giftCardEntry = pgTable('gift_card_entry', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  giftCardId: uuid('gift_card_id').notNull().references(() => giftCard.id, { onDelete: 'restrict' }),
  /** issue | spend | refund_back | buyer_refund | freeze | unfreeze */
  kind: text('kind').notNull(),
  /** + onto the card, − off it; 0 for freeze and unfreeze */
  amountPesewas: integer('amount_pesewas').notNull(),
  balanceAfterPesewas: integer('balance_after_pesewas').notNull(),
  bookingCode: text('booking_code'),
  paymentId: uuid('payment_id'),
  refundId: uuid('refund_id').unique(),
  reason: text('reason'),
  byUser: uuid('by_user').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  check('gift_card_entry_kind_check', sql`${t.kind} in ('issue', 'spend', 'refund_back', 'buyer_refund', 'freeze', 'unfreeze')`),
  index('gift_card_entry_card_idx').on(t.giftCardId, t.createdAt)
])

/** An affiliate (D171): a partner organisation or a person 82Brands names */
export const affiliate = pgTable('affiliate', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The `?ref=` in their link: lower case letters, digits and dashes */
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  partnerOrganizationId: uuid('partner_organization_id').references(() => organization.id, { onDelete: 'set null' }),
  /** The tour organiser this is (#992, D429): their share follows System → Groups and split payment; null for an affiliate, and once an organiser is removed */
  organiserId: uuid('organiser_id').unique().references(() => organization.id, { onDelete: 'set null' }),
  /** The scout this pays (#1107, D503): what they earned is in `scout_pay_line`, never a share of a booking; null for an affiliate, and once the person is deleted */
  scoutId: uuid('scout_id').unique().references(() => user.id, { onDelete: 'set null' }),
  /** Their own share, overriding the setting: margin_percent (basis points) | fixed (pesewas); null = the setting */
  shareKind: text('share_kind'),
  shareValue: integer('share_value'),
  /** Paystack's recipient code for their mobile money, never the number (D124) */
  payoutRecipientRef: text('payout_recipient_ref'),
  /** A person's Ghana Card PIN (or a TIN) for the withholding tax return (#606, D257); a partner organisation's is on the organisation. Never logged */
  taxId: text('tax_id'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('affiliate_one_kind_check', sql`${t.organiserId} is null or ${t.partnerOrganizationId} is null`),
  check('affiliate_scout_check', sql`${t.scoutId} is null or (${t.organiserId} is null and ${t.partnerOrganizationId} is null)`),
  check('affiliate_slug_check', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{1,40}$'`),
  check('affiliate_share_check', sql`(${t.shareKind} is null and ${t.shareValue} is null) or (${t.shareKind} in ('margin_percent', 'fixed') and ${t.shareValue} >= 0)`)
])

/** What an affiliate earned on one booking, once its trip was completed (D171) */
export const affiliateEarning = pgTable('affiliate_earning', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  affiliateId: uuid('affiliate_id').notNull().references(() => affiliate.id, { onDelete: 'restrict' }),
  bookingId: uuid('booking_id').notNull(),
  bookingCode: text('booking_code').notNull(),
  onDate: date('on_date').notNull(),
  marginPesewas: integer('margin_pesewas').notNull(),
  amountPesewas: integer('amount_pesewas').notNull(),
  /** How the margin was worked out (#549, D215): the price, money off, taxes, partner rates, Paystack's fee */
  marginParts: jsonb('margin_parts').$type<Record<string, number>>(),
  /** Withholding tax when it's paid (D216): the rate in basis points and what was held back */
  whtRateBp: integer('wht_rate_bp').notNull().default(0),
  withheldPesewas: integer('withheld_pesewas').notNull().default(0),
  /** owed | paid */
  status: text('status').notNull().default('owed'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  reference: text('reference'),
  paidBy: uuid('paid_by').references(() => user.id, { onDelete: 'set null' }),
  /** The payout it is on (#533, D228): paid when that payout is; null if not on one yet, or marked paid by hand before #533 */
  payoutId: uuid('payout_id').references(() => payout.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('affiliate_earning_booking_unique').on(t.bookingId),
  index('affiliate_earning_payout_idx').on(t.payoutId),
  check('affiliate_earning_status_check', sql`${t.status} in ('owed', 'paid')`),
  check('affiliate_earning_money_check', sql`${t.amountPesewas} >= 0`),
  index('affiliate_earning_affiliate_idx').on(t.affiliateId, t.status)
])
