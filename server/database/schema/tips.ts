/**
 * Spotters' tips (#1110, D507 to D509): someone tells us of a place by
 * WhatsApp, we answer within R24's days, and what comes of it earns them
 * something. Server only: RLS on with no policy.
 *
 * A tip holds no more about the business than its name and a phone, and the
 * phone goes once the tip is answered (on a yes it moves to the atlas entry).
 * The spotter's own number is what we answer to: it is on no page, in no
 * event and in no log, and goes when they ask or when it is old.
 */
import { boolean, check, date, doublePrecision, index, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { organization } from './organization'
import { payout } from './booking'
import { affiliate, giftCard } from './codes'
import { atlasCategory, atlasEntry } from './atlas'

/** Someone who sent a tip, known by the number they wrote from */
export const tipSpotter = pgTable('tip_spotter', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  /** The number in +… form, or Meta's id for someone who hides theirs; null once forgotten */
  contact: text('contact'),
  /** A keyed hash of it (contactHash), which finds them again; null once forgotten */
  contactHash: text('contact_hash').unique(),
  /** What "Found by" says, in their own words; null when they'd rather not */
  creditName: text('credit_name'),
  /** Paid in cash, as this affiliate, once cash is on (D508): a sys-admin's choice. Null: trip credit */
  payeeId: uuid('payee_id').references(() => affiliate.id, { onDelete: 'restrict' }),
  forgottenAt: timestamp('forgotten_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('tip_spotter_org_idx').on(t.organizationId),
  check('tip_spotter_forgotten_check', sql`(${t.contact} is null) = (${t.contactHash} is null) and (${t.forgottenAt} is null) = (${t.contact} is not null)`)
])

export const tip = pgTable('tip', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  spotterId: uuid('spotter_id').notNull().references(() => tipSpotter.id, { onDelete: 'restrict' }),
  /** Meta's own id for the message it began with, so one that arrives twice is one tip */
  messageKey: text('message_key').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').references(() => atlasCategory.key, { onDelete: 'restrict' }),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  /** The business's own phone, until the tip is answered */
  contactPhone: text('contact_phone'),
  /** Its photo in the private store, until some days after the answer */
  photoId: uuid('photo_id'),
  /** What the chat asked last: kind | place | contact; null when nothing is asked any more */
  asking: text('asking'),
  /** When we last wrote in the chat about it: it takes a pin or a photo for some hours after */
  askedAt: timestamp('asked_at', { withTimezone: true }),
  /** The partner whose number it came from, when it did: they earn the scout's fee (D508) */
  partnerId: uuid('partner_id').references(() => organization.id, { onDelete: 'set null' }),
  /** Its entry in the atlas, "heard of" until somebody has looked */
  atlasEntryId: uuid('atlas_entry_id').references(() => atlasEntry.id, { onDelete: 'set null' }),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  /** new | duplicate | wrong | own */
  verdict: text('verdict'),
  judgedAt: timestamp('judged_at', { withTimezone: true }),
  judgedBy: uuid('judged_by').references(() => user.id, { onDelete: 'set null' }),
  /** The phone on it was the spotter's own, or their business's: seen at the first answer, before the phone goes, so no later one can say "new" */
  ownNumber: boolean('own_number').notNull().default(false),
  /** The day we told the business how we heard of it */
  toldOn: date('told_on'),
  toldBy: uuid('told_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  index('tip_spotter_idx').on(t.spotterId, t.receivedAt),
  index('tip_waiting_idx').on(t.organizationId, t.receivedAt).where(sql`${t.verdict} is null`),
  index('tip_entry_idx').on(t.atlasEntryId),
  check('tip_pin_check', sql`(${t.lat} is null) = (${t.lng} is null) and (${t.lat} is null or (${t.lat} between -90 and 90 and ${t.lng} between -180 and 180))`),
  check('tip_asking_check', sql`(${t.asking} is null or ${t.asking} in ('kind', 'place', 'contact')) and (${t.asking} is null or ${t.askedAt} is not null)`),
  check('tip_verdict_check', sql`(${t.verdict} is null or ${t.verdict} in ('new', 'duplicate', 'wrong', 'own')) and (${t.verdict} is null) = (${t.judgedAt} is null)`),
  // Answered: nothing more is asked, and the business's phone isn't kept here
  check('tip_answered_check', sql`${t.verdict} is null or (${t.asking} is null and ${t.contactPhone} is null)`)
])

/** What one tip earned, once for each thing that came of it (D508) */
export const tipReward = pgTable('tip_reward', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  tipId: uuid('tip_id').notNull().references(() => tip.id, { onDelete: 'restrict' }),
  spotterId: uuid('spotter_id').notNull().references(() => tipSpotter.id, { onDelete: 'restrict' }),
  /** new | live | booked | partner (the scout's fee, for a partner who brought another) */
  what: text('what').notNull(),
  /** The product or the scout's prospect it was earned for: one of those pays once, whichever tips are put together or kept apart later. Null for "new" */
  about: uuid('about'),
  /** As the setting was when it was earned */
  amountPesewas: integer('amount_pesewas').notNull(),
  earnedAt: timestamp('earned_at', { withTimezone: true }).defaultNow().notNull(),
  /** waiting | card (trip credit given) | cash (for the payout list) | lapsed (their number was forgotten first) */
  state: text('state').notNull().default('waiting'),
  /** What a waiting one waits for: share | month | person | size (more than the most allowed, so a setting has to change) */
  waits: text('waits'),
  /** The day it was given: the month it counts in */
  givenOn: date('given_on'),
  giftCardId: uuid('gift_card_id').unique().references(() => giftCard.id, { onDelete: 'restrict' }),
  payoutId: uuid('payout_id').references(() => payout.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('tip_reward_once').on(t.tipId, t.what),
  unique('tip_reward_about_once').on(t.about, t.what),
  index('tip_reward_state_idx').on(t.organizationId, t.state, t.earnedAt),
  index('tip_reward_spotter_idx').on(t.spotterId, t.givenOn),
  index('tip_reward_payout_idx').on(t.payoutId),
  check('tip_reward_what_check', sql`${t.what} in ('new', 'live', 'booked', 'partner')`),
  check('tip_reward_amount_check', sql`${t.amountPesewas} > 0`),
  check('tip_reward_state_check', sql`${t.state} in ('waiting', 'card', 'cash', 'lapsed') and (${t.waits} is null or (${t.state} = 'waiting' and ${t.waits} in ('share', 'month', 'person', 'size')))`),
  // Given has a day; a card has its card, and only cash is ever on a payout
  check('tip_reward_given_check', sql`(${t.state} in ('card', 'cash')) = (${t.givenOn} is not null) and (${t.state} = 'card') = (${t.giftCardId} is not null) and (${t.payoutId} is null or ${t.state} = 'cash')`)
])
