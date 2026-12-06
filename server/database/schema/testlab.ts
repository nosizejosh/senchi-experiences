/**
 * Test Lab (D64, #279): paid remote testers and the test plans they run.
 *
 * Platform tables, not tenant tables: no organization_id. RLS is on with no
 * policy (like two_factor); only server routes read them, sys-admins through
 * /api/admin/lab and each tester their own row through /api/lab. MoMo
 * details are never logged or put in audit details, and `tester` is not in
 * ADMIN_READABLE_TABLES.
 */
import { check, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'

/** A phone or laptop a tester tests on (#280 fills the report form from these) */
export interface TesterDevice {
  /** iphone | samsung | tecno-infinix | android-other | laptop */
  kind: string
  model: string
  os?: string
  browsers?: string[]
}

export const tester = pgTable('tester', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  userId: uuid('user_id').notNull().unique().references(() => user.id, { onDelete: 'cascade' }),
  /** active | paused | ended: only active testers get rounds and can report */
  status: text('status').notNull().default('active'),
  devices: jsonb('devices').$type<TesterDevice[]>().notNull().default([]),
  /** Paid by mobile money (D64): visible to the tester and sys-admins only */
  momoName: text('momo_name'),
  momoNumber: text('momo_number'),
  /** mtn | telecel | airteltigo */
  momoNetwork: text('momo_network'),
  /** The contractor agreement with confidentiality, signed before access */
  agreementSignedOn: date('agreement_signed_on'),
  /** Sys-admins only */
  notes: text('notes'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('tester_status_check', sql`${t.status} in ('active', 'paused', 'ended')`),
  check('tester_momo_network_check', sql`${t.momoNetwork} is null or ${t.momoNetwork} in ('mtn', 'telecel', 'airteltigo')`)
])

/** A Senchi test plan (a Claude Doc named "Senchi test plan: <area>") */
export const testPlan = pgTable('test_plan', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  name: text('name').notNull().unique(),
  docUrl: text('doc_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('test_plan_doc_url_check', sql`${t.docUrl} is null or ${t.docUrl} like 'https://%'`)
])

/**
 * One numbered test (A1, C12). Loaded from the plan by pasted CSV; a test
 * dropped from a later load is retired, never deleted, so reports keep it.
 */
export const testCase = pgTable('test_case', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  planId: uuid('plan_id').notNull().references(() => testPlan.id, { onDelete: 'cascade' }),
  /** 0 (test data) or A, B … AG */
  section: text('section').notNull(),
  number: text('number').notNull(),
  title: text('title').notNull(),
  /** Standard time; pay counts at most 1.5 times this (D64) */
  minutes: integer('minutes').notNull().default(5),
  /** guest | backoffice | sysadmin (sysadmin sections stay with Josh) */
  access: text('access').notNull().default('guest'),
  sortOrder: integer('sort_order').notNull().default(0),
  retiredAt: timestamp('retired_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('test_case_plan_number_idx').on(t.planId, t.number),
  index('test_case_plan_section_idx').on(t.planId, t.section),
  check('test_case_minutes_check', sql`${t.minutes} between 1 and 240`),
  check('test_case_access_check', sql`${t.access} in ('guest', 'backoffice', 'sysadmin')`)
])
