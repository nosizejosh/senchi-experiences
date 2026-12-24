/**
 * Test Lab (D64, #279): paid remote testers and the test plans they run.
 *
 * Platform tables, not tenant tables: no organization_id. RLS is on with no
 * policy (like two_factor); only server routes read them, sys-admins through
 * /api/admin/lab and each tester their own row through /api/lab. MoMo
 * details are never logged or put in audit details, and `tester` is not in
 * ADMIN_READABLE_TABLES.
 */
import { boolean, check, customType, date, index, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'

/** Postgres bytea as a Node Buffer */
const bytea = customType<{ data: Buffer, driverData: Buffer }>({ dataType: () => 'bytea' })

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

/**
 * A round of testing (D64, #280, #282): one release or pull request, a due
 * date, and the sections each tester runs on which phone and network.
 */
export const testRound = pgTable('test_round', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  name: text('name').notNull(),
  /** full | regression | spot */
  kind: text('kind').notNull().default('full'),
  /** What is being tested: "release 0.2.0", "PR #295" */
  source: text('source'),
  dueOn: date('due_on').notNull(),
  /** open | closed: testers see and report on open rounds only */
  status: text('status').notNull().default('open'),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('test_round_kind_check', sql`${t.kind} in ('full', 'regression', 'spot')`),
  check('test_round_status_check', sql`${t.status} in ('open', 'closed')`)
])

/** One tester running one section of a plan on one cell of the device and network matrix */
export const testAssignment = pgTable('test_assignment', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  roundId: uuid('round_id').notNull().references(() => testRound.id, { onDelete: 'cascade' }),
  testerId: uuid('tester_id').notNull().references(() => tester.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id').notNull().references(() => testPlan.id, { onDelete: 'cascade' }),
  section: text('section').notNull(),
  /** A key of LAB_CELLS (layers/testlab/shared/utils/labMatrix.ts) */
  cell: text('cell').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, t => [
  uniqueIndex('test_assignment_unique_idx').on(t.roundId, t.testerId, t.planId, t.section, t.cell),
  index('test_assignment_tester_idx').on(t.testerId)
])

/**
 * A tester's report on one test of an assignment, and its review (#280,
 * #281). Resubmitting after a rejection updates the same row. Minutes and
 * verified minutes drive pay (D64).
 */
export const testReport = pgTable('test_report', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  assignmentId: uuid('assignment_id').notNull().references(() => testAssignment.id, { onDelete: 'cascade' }),
  caseId: uuid('case_id').notNull().references(() => testCase.id, { onDelete: 'cascade' }),
  testerId: uuid('tester_id').notNull().references(() => tester.id, { onDelete: 'cascade' }),
  /** pass | fail | blocked */
  result: text('result').notNull(),
  deviceKind: text('device_kind').notNull(),
  deviceModel: text('device_model').notNull(),
  os: text('os'),
  browser: text('browser').notNull(),
  /** wifi | 4g | 3g | patchy */
  network: text('network').notNull(),
  downMbps: real('down_mbps').notNull(),
  upMbps: real('up_mbps'),
  latencyMs: integer('latency_ms'),
  /** Town only, never GPS (D64) */
  town: text('town').notNull(),
  build: text('build').notNull(),
  notes: text('notes'),
  steps: text('steps'),
  minutes: integer('minutes').notNull(),
  /** test_evidence ids, at most 5 */
  evidence: jsonb('evidence').$type<string[]>().notNull().default([]),
  recordingUrl: text('recording_url'),
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  /** pending | accepted | rejected */
  reviewStatus: text('review_status').notNull().default('pending'),
  reviewReason: text('review_reason'),
  verifiedMinutes: integer('verified_minutes'),
  reviewedBy: uuid('reviewed_by').references(() => user.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at'),
  /** The GitHub issue an accepted failure opened, or the open one it repeats */
  issueNumber: integer('issue_number'),
  /** True when this report opened the issue (earns the quality bonus) */
  newIssue: boolean('new_issue').notNull().default(false)
}, t => [
  uniqueIndex('test_report_assignment_case_idx').on(t.assignmentId, t.caseId),
  index('test_report_review_idx').on(t.reviewStatus, t.reviewedAt),
  index('test_report_tester_idx').on(t.testerId),
  check('test_report_result_check', sql`${t.result} in ('pass', 'fail', 'blocked')`),
  check('test_report_network_check', sql`${t.network} in ('wifi', '4g', '3g', 'patchy')`),
  check('test_report_review_check', sql`${t.reviewStatus} in ('pending', 'accepted', 'rejected')`),
  check('test_report_minutes_check', sql`${t.minutes} between 1 and 480`),
  check('test_report_recording_check', sql`${t.recordingUrl} is null or ${t.recordingUrl} like 'https://%'`)
])

/**
 * A screenshot for a report (D65): resized on the phone, kept in Postgres
 * (private, no file store needed), served only to its tester and
 * sys-admins, deleted 60 days (by default) after its report is reviewed.
 */
export const testEvidence = pgTable('test_evidence', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  testerId: uuid('tester_id').notNull().references(() => tester.id, { onDelete: 'cascade' }),
  reportId: uuid('report_id').references(() => testReport.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  bytes: bytea('bytes').notNull(),
  size: integer('size').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, t => [
  index('test_evidence_report_idx').on(t.reportId),
  check('test_evidence_mime_check', sql`${t.mime} in ('image/jpeg', 'image/png', 'image/webp')`),
  check('test_evidence_size_check', sql`${t.size} between 1 and 716800`)
])
