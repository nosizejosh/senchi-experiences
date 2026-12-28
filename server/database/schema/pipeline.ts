/**
 * @fileoverview The pipeline (#1095, D439, D440): who 82Brands is trying to
 * win, and how long a quote takes.
 *
 * Every lead belongs to the platform organisation (82Brands), never to a host
 * or a partner, so both tables have RLS on and no policy: only the server
 * reads them, for sys-admins. A lead's contact is a person at work: a name and
 * a role, never logged. See docs/code/73-pipeline.md.
 *
 * All money is integer pesewas.
 */
import { sql } from 'drizzle-orm'
import { check, date, foreignKey, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { booking } from './booking'
import { corporateAccount } from './corporate'

export const pipelineLead = pgTable('pipeline_lead', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  /** Who we talk to there, and what they do: a person's name, never logged */
  contactName: text('contact_name'),
  contactRole: text('contact_role'),
  stage: text('stage').notNull().default('found'),
  stageAt: timestamp('stage_at', { withTimezone: true }).defaultNow().notNull(),
  /** What it could be worth, as we guess it: counted nowhere as money */
  valuePesewas: integer('value_pesewas'),
  /** Where it came from, in our words */
  source: text('source'),
  ownerId: uuid('owner_id').references(() => user.id, { onDelete: 'set null' }),
  nextStep: text('next_step'),
  nextOn: date('next_on'),
  /** When the next step or its date last changed: how long an open lead has gone without one is counted from here (R13) */
  nextChangedAt: timestamp('next_changed_at', { withTimezone: true }).defaultNow().notNull(),
  notes: text('notes'),
  /** The Company it became once won (D223), and the host that Company buys from */
  accountId: uuid('account_id'),
  accountOrganizationId: uuid('account_organization_id'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('pipeline_lead_id_org_unique').on(t.id, t.organizationId),
  uniqueIndex('pipeline_lead_name_idx').on(t.organizationId, t.kind, sql`lower(${t.name})`),
  index('pipeline_lead_stage_idx').on(t.organizationId, t.stage, t.nextOn),
  foreignKey({
    name: 'pipeline_lead_account_fk',
    columns: [t.accountId, t.accountOrganizationId],
    foreignColumns: [corporateAccount.id, corporateAccount.organizationId]
  }).onDelete('set null'),
  check('pipeline_lead_kind_check', sql`${t.kind} in ('company', 'institution', 'organiser', 'sponsor')`),
  check('pipeline_lead_stage_check', sql`${t.stage} in ('found', 'approached', 'talking', 'quoted', 'won', 'lost')`),
  check('pipeline_lead_value_check', sql`${t.valuePesewas} is null or ${t.valuePesewas} between 0 and 1000000000`),
  check('pipeline_lead_next_check', sql`${t.nextOn} is null or ${t.nextStep} is not null`),
  check('pipeline_lead_account_check', sql`(${t.accountId} is null) = (${t.accountOrganizationId} is null)`),
  check('pipeline_lead_text_check', sql`char_length(${t.name}) between 2 and 120 and coalesce(char_length(${t.contactName}), 0) <= 120 and coalesce(char_length(${t.contactRole}), 0) <= 120 and coalesce(char_length(${t.source}), 0) <= 120 and coalesce(char_length(${t.nextStep}), 0) <= 300 and coalesce(char_length(${t.notes}), 0) <= 2000`)
])

/** A quote made for a lead (D440): the booking it is on, when they asked and when the first quote went. A booking is one lead's at most */
export const pipelineQuote = pgTable('pipeline_quote', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  leadId: uuid('lead_id').notNull(),
  bookingId: uuid('booking_id')
    .notNull()
    .references(() => booking.id, { onDelete: 'cascade' }),
  /** When they asked: the booking's own time, or earlier when they rang or wrote first */
  askedAt: timestamp('asked_at', { withTimezone: true }).notNull(),
  /** When the first quote was sent; a quote sent again never moves it */
  quotedAt: timestamp('quoted_at', { withTimezone: true }),
  linkedBy: uuid('linked_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  unique('pipeline_quote_booking_unique').on(t.bookingId),
  index('pipeline_quote_lead_idx').on(t.leadId),
  index('pipeline_quote_waiting_idx').on(t.askedAt).where(sql`${t.quotedAt} is null`),
  foreignKey({
    name: 'pipeline_quote_lead_same_org_fk',
    columns: [t.leadId, t.organizationId],
    foreignColumns: [pipelineLead.id, pipelineLead.organizationId]
  }).onDelete('cascade'),
  check('pipeline_quote_times_check', sql`${t.quotedAt} is null or ${t.quotedAt} >= ${t.askedAt}`)
])
