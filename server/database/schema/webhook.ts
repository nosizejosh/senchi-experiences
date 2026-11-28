/**
 * Webhook Processing Schema
 * 
 * Tracks processed webhook events for idempotency.
 */

import { pgTable, text, timestamp, jsonb } from 'drizzle-orm/pg-core'

export const processedWebhook = pgTable('processed_webhook', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull(),
  provider: text('provider').notNull(), // 'stripe' | 'polar'
  eventType: text('event_type').notNull(),
  payload: jsonb('payload'),
  processedAt: timestamp('processed_at').defaultNow().notNull()
})
