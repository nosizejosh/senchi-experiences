/**
 * WhatsApp (#43, #507, #61, D299 to D302). Server only: RLS on with no
 * policy, so no tenant or browser reads any of it directly; the back office
 * gets what a person may see through its own routes.
 */
import { boolean, check, date, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { organization } from './organization'
import { booking, bookingLine } from './booking'
import { conciergeConversation } from './concierge'
import { ruleRun } from './rules'

export const MESSAGE_STATUSES = ['sending', 'sent', 'delivered', 'read', 'unclear', 'held', 'failed', 'no_address', 'not_configured'] as const
export type MessageStatus = typeof MESSAGE_STATUSES[number]

/**
 * One message on one channel, logged against its booking (TRD Messaging), or
 * against the platform organisation for the few about none (#715, D339): an
 * occasion that opened and an alert to the team.
 * Every WhatsApp message to a guest or partner has a row, and is claimed
 * here before it is sent, so it goes once; the messages that only exist
 * with WhatsApp (D300) keep their SMS and email rows here too. Receipts,
 * split reminders and weather messages keep those in their own ledgers.
 * Holds the kind, template and outcome, never a number, a name or, once it
 * is settled, any text.
 */
export const messageLog = pgTable('message_log', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** Null, as `audience` is, only for a message about no booking (#715) */
  bookingId: uuid('booking_id'),
  /** The stop a partner's message is about */
  lineId: uuid('line_id').references(() => bookingLine.id, { onDelete: 'cascade' }),
  audience: text('audience').$type<'guest' | 'partner' | 'staff'>(),
  kind: text('kind').notNull(),
  /** What it is about, unique for its kind: a payment's id, a trip's date */
  subject: text('subject').notNull(),
  channel: text('channel').$type<'whatsapp' | 'sms' | 'email'>().notNull(),
  template: text('template'),
  status: text('status').$type<MessageStatus>().notNull().default('sending'),
  providerId: text('provider_id'),
  /** A keyed hash of who it went to (contactHash), so a reply can be matched to it */
  toHash: text('to_hash'),
  error: text('error'),
  errorCode: integer('error_code'),
  /** Refused for now (a rate limit): the job may try WhatsApp again, unless a text has covered it */
  retry: boolean('retry').notNull().default(false),
  /** The text to send if Meta says later that this wasn't delivered; cleared as soon as that is known, and after two days */
  coverText: text('cover_text'),
  /** What a text did for a WhatsApp message that didn't get there: sending, then SMS's own outcome */
  cover: text('cover'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('message_log_once').on(t.kind, t.subject, t.channel),
  index('message_log_booking_idx').on(t.bookingId),
  index('message_log_provider_idx').on(t.providerId).where(sql`${t.providerId} is not null`),
  index('message_log_to_idx').on(t.toHash, t.createdAt),
  index('message_log_cover_idx').on(t.updatedAt).where(sql`${t.coverText} is not null`),
  foreignKey({ name: 'message_log_booking_same_org_fk', columns: [t.bookingId, t.organizationId], foreignColumns: [booking.id, booking.organizationId] }).onDelete('cascade'),
  check('message_log_about_check', sql`(${t.bookingId} is null) = (${t.audience} is null)`),
  check('message_log_audience_check', sql`${t.audience} in ('guest', 'partner', 'staff')`),
  check('message_log_channel_check', sql`${t.channel} in ('whatsapp', 'sms', 'email')`),
  check('message_log_status_check', sql`${t.status} in ('sending', 'sent', 'delivered', 'read', 'unclear', 'held', 'failed', 'no_address', 'not_configured')`)
])

/** One line of a WhatsApp chat as kept: contact details and codes are taken out before it is stored */
export interface WhatsAppChatMessage {
  from: 'guest' | 'concierge' | 'person' | 'site'
  text: string
  at: string
  /** The notice it came from or answers, so a job run again neither repeats a line nor a reply */
  ref?: string
  /** The line that says an AI answers (D239), sent once */
  intro?: boolean
}

/** Why a chat is waiting for a person (D302) */
export const CHAT_REASONS = ['asked', 'not_understood', 'review', 'off', 'limit', 'error'] as const
export type ChatReason = typeof CHAT_REASONS[number]

/**
 * A guest's chat with the business number (#61, D302): who answers now (the
 * concierge or a person), the words, and the contact a person's reply goes
 * to. Deleted 30 days after the guest last wrote, and when they are
 * forgotten.
 */
export const whatsappChat = pgTable('whatsapp_chat', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The number in +… form, or Meta's id for someone who hides theirs. Never logged */
  contact: text('contact').notNull(),
  contactHash: text('contact_hash').notNull().unique(),
  /** The host whose people answer it, set when it goes to a person */
  organizationId: uuid('organization_id').references(() => organization.id, { onDelete: 'set null' }),
  state: text('state').$type<'concierge' | 'person'>().notNull().default('concierge'),
  reason: text('reason').$type<ChatReason>(),
  /** Waiting for a person since; cleared by their reply, set again by the guest's next words */
  waitingSince: timestamp('waiting_since', { withTimezone: true }),
  /** When the host was emailed about this handover */
  toldAt: timestamp('told_at', { withTimezone: true }),
  /** Messages in a row the concierge couldn't make sense of or answer */
  misses: integer('misses').notNull().default(0),
  conversationId: uuid('conversation_id').references(() => conciergeConversation.id, { onDelete: 'set null' }),
  messages: jsonb('messages').$type<WhatsAppChatMessage[]>().notNull().default([]),
  lastGuestAt: timestamp('last_guest_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('whatsapp_chat_waiting_idx').on(t.organizationId, t.waitingSince).where(sql`${t.state} = 'person'`),
  index('whatsapp_chat_last_idx').on(t.lastGuestAt),
  check('whatsapp_chat_state_check', sql`${t.state} in ('concierge', 'person')`)
])

/** What a webhook notice leaves for its job: no number, no name, words already scrubbed */
export type WhatsAppEventData =
  | { type: 'status', id: string, ref: string | null, status: string, code: number | null, title: string | null, at: string | null }
  | { type: 'guest', chatId: string, text: string | null, media: string | null, contextId: string | null, partnerIds: string[], stop: 'stop' | 'start' | null }
  | { type: 'partner', partnerIds: string[], payload: string | null, contextId: string | null, stop: 'stop' | 'start' | null }
  /** I've got it, from someone on the duty roster (#1112): who, and which call */
  | { type: 'duty', personId: string, callId: string }
  /** About a spotter's tip (#1110): what to answer, and Meta's id for a photo to fetch. The tip itself is in its own table */
  | { type: 'tip', chatId: string, tipId: string | null, say: 'how' | 'mine' | 'credit' | 'too_many' | 'ask', first: boolean, photo: string | null }

/**
 * A notice from Meta, stored after its signature is checked, answered 200 at
 * once and processed by the `whatsapp.event` job, as Paystack's are (D71).
 * `event_key` is Meta's own message id, so a repeat is stored once.
 */
export const whatsappEvent = pgTable('whatsapp_event', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  eventKey: text('event_key').notNull().unique(),
  data: jsonb('data').$type<WhatsAppEventData>(),
  /** received | processed | failed (gave up after retries) */
  state: text('state').notNull().default('received'),
  attempts: integer('attempts').notNull().default(0),
  note: text('note'),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true })
}, t => [
  index('whatsapp_event_state_idx').on(t.state, t.receivedAt),
  check('whatsapp_event_state_check', sql`${t.state} in ('received', 'processed', 'failed')`)
])

/** Numbers that replied STOP, as keyed hashes: nothing goes to them by WhatsApp until they reply START */
export const whatsappStop = pgTable('whatsapp_stop', {
  contactHash: text('contact_hash').primaryKey(),
  stoppedAt: timestamp('stopped_at', { withTimezone: true }).defaultNow().notNull()
})

/**
 * What a come-back rule remembers of one person (#1099, D510): one row for a
 * person and a rule, whatever the year, so the database itself refuses a
 * second message inside a year (`claimComeBack()`) and one after a reply.
 *
 * waiting (its playbook acted: it goes in the day's hours) | sent | held (the
 * outbox kept it back) | failed (Meta refused it) | dropped (undone, switched
 * off or no longer theirs to get before it went). Any of them is that year's.
 *
 * The person is a keyed hash, never a number. Always 82Brands' own. RLS on
 * with no policy: only the server reads it. docs/code/93-come-back-messages.md
 */
export const COME_BACK_STATES = ['waiting', 'sent', 'held', 'failed', 'dropped'] as const
export const comeBack = pgTable('come_back', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** Always the platform organisation; the server sets it */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  /** One of COME_BACK_KEYS (layers/messaging/shared/utils/comeBackRules.ts) */
  rule: text('rule').notNull(),
  personHash: text('person_hash').notNull(),
  /** The trip it is about; none once the guest is forgotten */
  bookingId: uuid('booking_id').references(() => booking.id, { onDelete: 'set null' }),
  /** The playbook's run that asked for it, so an undo finds what hasn't gone */
  runId: uuid('run_id').references(() => ruleRun.id, { onDelete: 'set null' }),
  dueOn: date('due_on').notNull(),
  state: text('state').$type<typeof COME_BACK_STATES[number]>().notNull().default('waiting'),
  /** The year is counted from here, whatever became of the message */
  claimedAt: timestamp('claimed_at', { withTimezone: true }).defaultNow().notNull(),
  triedAt: timestamp('tried_at', { withTimezone: true }),
  /** The last one that left, kept when the next year's is claimed */
  sentAt: timestamp('sent_at', { withTimezone: true }),
  /** They replied: this rule never writes to them again */
  stoppedAt: timestamp('stopped_at', { withTimezone: true })
}, t => [
  unique('come_back_person_once').on(t.rule, t.personHash),
  index('come_back_waiting_idx').on(t.claimedAt).where(sql`${t.state} = 'waiting'`),
  index('come_back_person_idx').on(t.personHash),
  index('come_back_run_idx').on(t.runId),
  check('come_back_state_check', sql`${t.state} in ('waiting', 'sent', 'held', 'failed', 'dropped')`),
  check('come_back_words_check', sql`${t.rule} ~ '^[a-z][a-z_]{2,40}$' and ${t.personHash} ~ '^[0-9a-f]{64}$'`),
  check('come_back_sent_check', sql`${t.state} <> 'sent' or ${t.sentAt} is not null`)
])
