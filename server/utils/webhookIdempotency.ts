/**
 * Webhook Idempotency Manager
 * 
 * Prevents duplicate webhook processing by tracking processed events.
 * 
 * This is a comprehensive webhook tracking system that can be used for:
 * - Payment webhooks (Stripe, Polar)
 * - Email service webhooks (Resend, SendGrid)
 * - Any external service that sends webhooks
 * 
 * The system uses a unique constraint on (event_id, provider) to ensure
 * that each event is only processed once, even if the webhook is retried.
 */

import { eq, and, lt } from 'drizzle-orm'
import { processedWebhook } from '../database/schema'
import { useDB } from './db'

/** Supported webhook providers */
export type WebhookProvider = 'stripe' | 'polar' | 'resend' | 'github' | 'custom'

/**
 * Check if a webhook event has already been processed
 */
export async function isWebhookProcessed(
  eventId: string,
  provider: WebhookProvider
): Promise<boolean> {
  const db = await useDB()
  
  const existing = await db
    .select()
    .from(processedWebhook)
    .where(
      and(
        eq(processedWebhook.eventId, eventId),
        eq(processedWebhook.provider, provider)
      )
    )
    .limit(1)
  
  return existing.length > 0
}

/**
 * Mark a webhook event as processed
 */
export async function markWebhookProcessed(
  eventId: string,
  provider: WebhookProvider,
  eventType: string,
  payload?: Record<string, any>
): Promise<void> {
  const db = await useDB()
  const { v7: uuidv7 } = await import('uuid')
  
  await db.insert(processedWebhook).values({
    id: uuidv7(),
    eventId,
    provider,
    eventType,
    payload: payload ? JSON.stringify(payload) : null,
    processedAt: new Date()
  })
  
  console.log(`[webhookIdempotency] Marked ${provider} event ${eventId} (${eventType}) as processed`)
}

/**
 * Process a webhook with idempotency check
 * Returns true if the webhook should be processed, false if already processed
 */
export async function processWebhookIdempotent(
  eventId: string,
  provider: WebhookProvider,
  eventType: string,
  handler: () => Promise<void>,
  payload?: Record<string, any>
): Promise<{ processed: boolean; skipped: boolean }> {
  // Check if already processed
  const alreadyProcessed = await isWebhookProcessed(eventId, provider)
  
  if (alreadyProcessed) {
    console.log(`[webhookIdempotency] Skipping duplicate ${provider} event ${eventId} (${eventType})`)
    return { processed: false, skipped: true }
  }
  
  try {
    // Process the webhook
    await handler()
    
    // Mark as processed
    await markWebhookProcessed(eventId, provider, eventType, payload)
    
    return { processed: true, skipped: false }
  } catch (error) {
    console.error(`[webhookIdempotency] Error processing ${provider} event ${eventId}:`, error)
    throw error
  }
}

/**
 * Clean up old processed webhook records (run via cron job)
 * Keeps records for 30 days by default
 */
export async function cleanupOldWebhookRecords(
  retentionDays: number = 30
): Promise<{ deleted: number }> {
  const db = await useDB()
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - retentionDays)
  
  // Note: Drizzle doesn't have a direct delete with return count
  // We'll count first, then delete
  const oldRecords = await db
    .select()
    .from(processedWebhook)
    .where(lt(processedWebhook.processedAt, cutoffDate))
  
  // For now, we'll just log - actual deletion would need raw SQL or different approach
  console.log(`[webhookIdempotency] Found ${oldRecords.length} records older than ${retentionDays} days`)
  
  // TODO: Implement actual deletion when needed
  // await db.delete(processedWebhook).where(lt(processedWebhook.processedAt, cutoffDate))
  
  return { deleted: 0 }
}
