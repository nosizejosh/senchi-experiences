/**
 * @fileoverview The AI Sales desk's work for 82Brands' pipeline (#1096, D471
 * to D473): a lead's research card, its drafts, and the batches it proposed.
 *
 * All 82Brands' own, like the leads (D439): `organization_id` is the platform
 * organisation, a card or a draft is of a lead of that same organisation, and
 * RLS is on with no policy, so only the server reads a row, for sys-admins.
 * No person's name is kept in any of them: a draft says [contact].
 */
import { sql } from 'drizzle-orm'
import { check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { booking } from './booking'
import { pipelineLead } from './pipeline'
import { approval } from './rules'

/** What is known of a lead from pages a person pasted. The pages' words are not kept, only each fact, the few words it rests on, and the address */
export const salesCard = pgTable('sales_card', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  leadId: uuid('lead_id').notNull(),
  facts: jsonb('facts').$type<Array<{ kind: 'does' | 'size' | 'reason', says: string, quote: string, url: string }>>().notNull(),
  /** One more each time pages are read again */
  version: integer('version').notNull().default(1),
  readBy: uuid('read_by').references(() => user.id, { onDelete: 'set null' }),
  readAt: timestamp('read_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('sales_card_lead_unique').on(t.leadId),
  foreignKey({ name: 'sales_card_lead_same_org_fk', columns: [t.leadId, t.organizationId], foreignColumns: [pipelineLead.id, pipelineLead.organizationId] }).onDelete('cascade')
])

export const salesDraft = pgTable('sales_draft', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  leadId: uuid('lead_id').notNull(),
  /** approach | follow_up | quote */
  kind: text('kind').$type<'approach' | 'follow_up' | 'quote'>().notNull(),
  /** What it is for, so it is written once: `approach`, the time the due step was set, or the booking's id */
  about: text('about').notNull(),
  bookingId: uuid('booking_id').references(() => booking.id, { onDelete: 'cascade' }),
  /** As the desk wrote them, then as they were approved; `sentAt` when a person says they sent it */
  messages: jsonb('messages').$type<Array<{ text: string, sentAt: string | null }>>().notNull().default([]),
  /** A quote's figures as the engine gave them, in pesewas, and what they are for: [price] in its words is written from these */
  figures: jsonb('figures').$type<{ total: number, perPerson: number | null, payNow: number | null, balance: number | null, balanceDue: string | null, date: string, guests: number }>(),
  /** writing (the model is asked) | written (waits for a yes) | ready | failed (a person has the task) | dropped (written again, or no longer due) */
  status: text('status').$type<'writing' | 'written' | 'ready' | 'failed' | 'dropped'>().notNull().default('writing'),
  approvalId: uuid('approval_id').references(() => approval.id, { onDelete: 'set null' }),
  /** Who asked for it; null when the hourly look did */
  askedBy: uuid('asked_by').references(() => user.id, { onDelete: 'set null' }),
  readyBy: uuid('ready_by').references(() => user.id, { onDelete: 'set null' }),
  readyAt: timestamp('ready_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  /** One live draft for each thing it can be for, however many looks and people ask at once */
  uniqueIndex('sales_draft_once_idx').on(t.leadId, t.kind, t.about).where(sql`${t.status} <> 'dropped'`),
  index('sales_draft_lead_idx').on(t.leadId, t.createdAt),
  foreignKey({ name: 'sales_draft_lead_same_org_fk', columns: [t.leadId, t.organizationId], foreignColumns: [pipelineLead.id, pipelineLead.organizationId] }).onDelete('cascade'),
  check('sales_draft_kind_check', sql`${t.kind} in ('approach', 'follow_up', 'quote')`),
  check('sales_draft_status_check', sql`${t.status} in ('writing', 'written', 'ready', 'failed', 'dropped')`),
  check('sales_draft_quote_check', sql`(${t.kind} = 'quote') = (${t.bookingId} is not null)`)
])

/** A week the desk said more companies should be written to (R15): once a week, whatever became of its task */
export const salesBatch = pgTable('sales_batch', {
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** The week's Monday */
  week: date('week').notNull(),
  /** Quotes out, and how many there should have been by that day */
  out: integer('quotes_out').notNull(),
  wanted: integer('quotes_wanted').notNull(),
  leadIds: jsonb('lead_ids').$type<string[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [primaryKey({ columns: [t.organizationId, t.week] })])
