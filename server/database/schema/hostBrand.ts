/**
 * @fileoverview The host brand add-on (#142, D38, D304).
 *
 * `host_brand` is one host's logo, colours, heading font and corners for its
 * own storefront pages, and who 82Brands bills for the add-on. It shows only
 * while `enabled`, which only a sys-admin changes. `brand_invoice` is what
 * 82Brands (the seller of record) invoices that host for it, paid by bank
 * transfer. Members read their host's rows; only the server writes.
 * All money is integer pesewas. See docs/code/56-host-brand.md.
 */
import { sql } from 'drizzle-orm'
import { boolean, check, date, index, integer, jsonb, pgTable, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import type { BrandInvoiceContent } from '../../../layers/themes/shared/utils/hostBrand'

export const hostBrand = pgTable('host_brand', {
  organizationId: uuid('organization_id')
    .primaryKey()
    .references(() => organization.id, { onDelete: 'cascade' }),
  /** Off until a sys-admin switches it on */
  enabled: boolean('enabled').notNull().default(false),
  /** https:// or /media/…; null shows the host's name */
  logoUrl: text('logo_url'),
  accent: text('accent').notNull(),
  accentInk: text('accent_ink').notNull(),
  headingFont: text('heading_font').notNull(),
  radius: text('radius').notNull(),
  /** Who the add-on is billed to, as its invoices name them */
  billingName: text('billing_name'),
  billingAddress: text('billing_address'),
  billingTin: text('billing_tin'),
  /** A person's email: never logged or printed */
  billingEmail: text('billing_email'),
  updatedBy: uuid('updated_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('host_brand_colours_check', sql`${t.accent} ~ '^#[0-9A-F]{6}$' and ${t.accentInk} ~ '^#[0-9A-F]{6}$'`),
  check('host_brand_logo_check', sql`${t.logoUrl} is null or (char_length(${t.logoUrl}) <= 600 and (${t.logoUrl} like 'https://%' or ${t.logoUrl} like '/media/%'))`)
])

/** 82Brands' invoice to a host for the add-on: its own series, BRD-2027-0001 */
export const brandInvoice = pgTable('brand_invoice', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host billed */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  year: smallint('year').notNull(),
  seq: integer('seq').notNull(),
  number: text('number').notNull().unique(),
  /** issued | paid | void */
  status: text('status').notNull().default('issued'),
  content: jsonb('content').$type<BrandInvoiceContent>().notNull(),
  totalPesewas: integer('total_pesewas').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
  issuedBy: uuid('issued_by').references(() => user.id, { onDelete: 'set null' }),
  /** The day the bank transfer reached 82Brands' account, and its reference */
  paidOn: date('paid_on'),
  paidReference: text('paid_reference'),
  paidBy: uuid('paid_by').references(() => user.id, { onDelete: 'set null' }),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedBy: uuid('voided_by').references(() => user.id, { onDelete: 'set null' }),
  voidReason: text('void_reason')
}, t => [
  unique('brand_invoice_year_seq_unique').on(t.year, t.seq),
  index('brand_invoice_org_idx').on(t.organizationId, t.issuedAt),
  check('brand_invoice_number_check', sql`${t.number} ~ '^BRD-[0-9]{4}-[0-9]{4,}$' and ${t.seq} >= 1`),
  check('brand_invoice_total_check', sql`${t.totalPesewas} > 0`),
  check('brand_invoice_status_check', sql`${t.status} in ('issued', 'paid', 'void') and (${t.status} = 'paid') = (${t.paidOn} is not null) and (${t.status} = 'void') = (${t.voidedAt} is not null)`),
  check('brand_invoice_void_reason_check', sql`${t.status} <> 'void' or char_length(coalesce(${t.voidReason}, '')) between 3 and 300`)
])
