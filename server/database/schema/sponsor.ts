/**
 * @fileoverview Sponsors of hunts (#1114, D518)
 *
 * A `sponsor` is a brand, a mall or a district assembly that pays for a hunt:
 * the name, words and logo players may see, once a sys-admin has read them
 * and switched them on. `hunt_sponsor` is one sponsor on one hunt: the places
 * its name goes, what it agreed to pay and what arrived, and the report
 * afterwards, which is counts and nothing else.
 *
 * No person's name, email or number is kept: who to talk to at a sponsor is
 * the pipeline's (#1095). Only the server reads and writes: RLS is on with no
 * policy. docs/code/67-go-hunts.md
 */
import { boolean, check, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { hunt } from './hunt'
import { huntTicket } from './huntTicket'
import { organization } from './organization'
import type { SponsorPlace, SponsorReport } from '../../../layers/trails/shared/utils/sponsor'

export const sponsor = pgTable('sponsor', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Whose sponsor it is: 82Brands, which opens every hunt (D386) */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  /** One line under the name */
  line: text('line'),
  /** https:// or /media/…; null shows the name alone */
  logoUrl: text('logo_url'),
  /** Off until a sys-admin has read it and switched it on. A change to its words or logo switches it off again */
  enabled: boolean('enabled').notNull().default(false),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('sponsor_org_idx').on(t.organizationId),
  check('sponsor_kind_check', sql`${t.kind} in ('brand', 'mall', 'assembly', 'other')`),
  check('sponsor_words_check', sql`char_length(${t.name}) between 2 and 60 and (${t.line} is null or char_length(${t.line}) <= 80)`),
  check('sponsor_logo_check', sql`${t.logoUrl} is null or (char_length(${t.logoUrl}) <= 600 and (${t.logoUrl} like 'https://%' or ${t.logoUrl} like '/media/%'))`)
])

export const huntSponsor = pgTable('hunt_sponsor', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  sponsorId: uuid('sponsor_id').notNull().references(() => sponsor.id, { onDelete: 'restrict' }),
  /** The hunt that is played, or the public one on sale; its title and day are kept for the report either way */
  huntId: uuid('hunt_id').references(() => hunt.id, { onDelete: 'set null' }),
  ticketId: uuid('ticket_id').references(() => huntTicket.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  onDate: date('on_date').notNull(),
  /** Where its name goes: keys of SPONSOR_PLACES */
  places: jsonb('places').$type<SponsorPlace[]>().notNull(),
  /** What it agreed to pay, and the day and reference of the bank transfer that arrived */
  fundsPesewas: integer('funds_pesewas').notNull(),
  receivedOn: date('received_on'),
  receivedReference: text('received_reference'),
  receivedBy: uuid('received_by').references(() => user.id, { onDelete: 'set null' }),
  /** Counts, made once when the hunt is over, before the players' own records are cleared */
  report: jsonb('report').$type<SponsorReport>(),
  reportedAt: timestamp('reported_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('hunt_sponsor_one_a_hunt').on(t.huntId).where(sql`${t.huntId} is not null`),
  uniqueIndex('hunt_sponsor_one_a_ticket').on(t.ticketId).where(sql`${t.ticketId} is not null`),
  index('hunt_sponsor_sponsor_idx').on(t.sponsorId),
  check('hunt_sponsor_of_one_check', sql`${t.huntId} is null or ${t.ticketId} is null`),
  check('hunt_sponsor_funds_check', sql`${t.fundsPesewas} between 0 and 1000000000`),
  check('hunt_sponsor_received_check', sql`(${t.receivedOn} is null) = (${t.receivedReference} is null)`),
  check('hunt_sponsor_report_check', sql`(${t.report} is null) = (${t.reportedAt} is null)`)
])
