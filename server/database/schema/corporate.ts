/**
 * @fileoverview Companies and their rate cards (#63, D223).
 *
 * A company account belongs to the host whose team days it buys (D24): the
 * host's members read it, owners and admins (or a sys-admin) change it, and
 * only the server writes. Its billing contact is a person's email: never
 * logged, never on an invoice. A rate card is the price per unit the company
 * agreed for a year (System → Bookings' months; at most 731 days), one card at a time per company; it
 * starts the quote, it never sets a price by itself. Invoices are in
 * booking.ts beside the booking they bill (D224).
 *
 * All money is integer pesewas. See docs/code/52-companies-and-invoices.md.
 */
import { sql } from 'drizzle-orm'
import { boolean, check, date, foreignKey, index, integer, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { product } from './catalogue'

export const corporateAccount = pgTable('corporate_account', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host the company buys from */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** The company's registered name, as its invoices name it */
  name: text('name').notNull(),
  /** Its postal or office address, for invoices */
  address: text('address'),
  /** Its Ghana TIN, for VAT invoices (P0012345678, C0012345678 or a Ghana Card number) */
  tin: text('tin'),
  /** Who invoices go to (staff send them): a person's email, never logged or printed */
  billingEmail: text('billing_email'),
  /** For staff: the HR contact, their purchase-order rules, anything to remember */
  notes: text('notes'),
  /** What it pays for each person on a team trip unless the trip says otherwise (#614, D253); null for none */
  defaultAllowancePesewas: integer('default_allowance_pesewas'),
  active: boolean('active').notNull().default(true),
  /** Credit terms (#583, D254): days after the trip's last day to pay, and the most it may owe at once; granted only by a sys-admin with two-step sign-in. Both null: no credit */
  creditDays: smallint('credit_days'),
  creditLimitPesewas: integer('credit_limit_pesewas'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('corporate_account_id_org_unique').on(t.id, t.organizationId),
  index('corporate_account_org_idx').on(t.organizationId, t.name),
  check('corporate_account_name_check', sql`char_length(${t.name}) between 2 and 120`),
  check('corporate_account_tin_check', sql`${t.tin} is null or ${t.tin} ~ '^[A-Z0-9-]{6,20}$'`),
  check('corporate_account_allowance_check', sql`${t.defaultAllowancePesewas} is null or ${t.defaultAllowancePesewas} between 100 and 1000000000`),
  check('corporate_account_credit_check', sql`(${t.creditDays} is null) = (${t.creditLimitPesewas} is null) and (${t.creditDays} is null or ${t.creditDays} between 1 and 120) and (${t.creditLimitPesewas} is null or ${t.creditLimitPesewas} between 100 and 1000000000)`),
  check('corporate_account_text_check', sql`coalesce(char_length(${t.address}), 0) <= 300 and coalesce(char_length(${t.notes}), 0) <= 1000 and coalesce(char_length(${t.billingEmail}), 0) <= 254`)
])

/** A company's prices for a time (D223): from and to inclusive, at most 731 days (D289); never two that overlap for one company */
export const rateCard = pgTable('rate_card', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  accountId: uuid('account_id').notNull(),
  validFrom: date('valid_from').notNull(),
  validTo: date('valid_to').notNull(),
  /** What staff read with it: what was agreed, with whom, anything it leaves out */
  note: text('note'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('rate_card_id_org_unique').on(t.id, t.organizationId),
  foreignKey({
    name: 'rate_card_account_same_org_fk',
    columns: [t.accountId, t.organizationId],
    foreignColumns: [corporateAccount.id, corporateAccount.organizationId]
  }).onDelete('restrict'),
  index('rate_card_account_idx').on(t.accountId, t.validFrom),
  check('rate_card_dates_check', sql`${t.validTo} >= ${t.validFrom} and ${t.validTo} - ${t.validFrom} <= 730`),
  check('rate_card_note_check', sql`coalesce(char_length(${t.note}), 0) <= 500`)
])

/** One product's price on a card, per the product's own unit (a person, a group, a car, a night), taxes included like any price (D215) */
export const rateCardPrice = pgTable('rate_card_price', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  rateCardId: uuid('rate_card_id').notNull(),
  productId: uuid('product_id').notNull(),
  unitPricePesewas: integer('unit_price_pesewas').notNull()
}, t => [
  unique('rate_card_price_product_unique').on(t.rateCardId, t.productId),
  foreignKey({
    name: 'rate_card_price_card_same_org_fk',
    columns: [t.rateCardId, t.organizationId],
    foreignColumns: [rateCard.id, rateCard.organizationId]
  }).onDelete('cascade'),
  foreignKey({
    name: 'rate_card_price_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('restrict'),
  check('rate_card_price_money_check', sql`${t.unitPricePesewas} > 0 and ${t.unitPricePesewas} <= 100000000`)
])

/**
 * A company's booking link (#585, D256): its people book at its rate card's
 * prices, named for the company, without signing in. Only the token's
 * SHA-256 is kept, so the link is shown once. One live link per company;
 * it ends on `expires_on`, or sooner when ended.
 */
export const companyLink = pgTable('company_link', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  accountId: uuid('account_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  /** The last day it works */
  expiresOn: date('expires_on').notNull(),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  endedBy: uuid('ended_by').references(() => user.id, { onDelete: 'set null' })
}, t => [
  foreignKey({
    name: 'company_link_account_same_org_fk',
    columns: [t.accountId, t.organizationId],
    foreignColumns: [corporateAccount.id, corporateAccount.organizationId]
  }).onDelete('restrict'),
  index('company_link_account_idx').on(t.accountId),
  uniqueIndex('company_link_one_live_idx').on(t.accountId).where(sql`${t.endedAt} is null`)
])
