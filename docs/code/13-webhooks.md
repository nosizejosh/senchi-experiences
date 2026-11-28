# Webhooks

This document covers webhook handling, idempotency, and integration patterns for external services.

## Table of Contents

- [Overview](#overview)
- [Webhook Idempotency System](#webhook-idempotency-system)
- [How Idempotency Works](#how-idempotency-works)
- [Integration Guide](#integration-guide)
- [Current Webhooks](#current-webhooks)
- [Best Practices](#best-practices)
- [Testing Webhooks](#testing-webhooks)
- [Troubleshooting](#troubleshooting)
- [Key Files](#key-files)

---

## Overview

Webhooks are HTTP callbacks from external services (payment providers, email services, etc.) that notify your application of events. This application uses a **centralized idempotency system** to prevent duplicate processing.

### Why Idempotency Matters

External services may send the same webhook multiple times due to:
- Network timeouts causing retries
- Service-side retry policies
- Manual redelivery from provider dashboards

Without idempotency, you might:
- Charge a customer twice
- Send duplicate emails
- Create duplicate database records
- Corrupt application state

---

## Webhook Idempotency System

### Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        WEBHOOK FLOW                                          │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  External Service (Stripe, Polar, etc.)                                     │
│           │                                                                  │
│           ▼                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │  Better Auth Plugin (signature verification)                        │    │
│  │  - Verifies webhook signature                                        │    │
│  │  - Parses payload                                                    │    │
│  │  - Calls your handler                                                │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
│           │                                                                  │
│           ▼                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │  processWebhookIdempotent()                                          │    │
│  │  1. Check if event_id exists in processed_webhook table              │    │
│  │  2. If exists → skip (return { skipped: true })                      │    │
│  │  3. If new → execute handler                                         │    │
│  │  4. Mark as processed in database                                    │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
│           │                                                                  │
│           ▼                                                                  │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │  Your Business Logic                                                 │    │
│  │  - Update subscription status                                        │    │
│  │  - Send notifications                                                │    │
│  │  - Log audit events                                                  │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Database Schema

**Table:** `processed_webhook`

| Column | Type | Description |
|--------|------|-------------|
| `id` | text | Primary key (UUIDv7) |
| `event_id` | text | Unique event ID from provider |
| `provider` | text | Provider name: `stripe`, `polar`, `resend`, `github`, `custom` |
| `event_type` | text | Event type (e.g., `subscription.created`) |
| `payload` | jsonb | Optional: stored event payload for debugging |
| `processed_at` | timestamp | When the event was processed |

**Indexes:**
- Unique index on `(event_id, provider)` - prevents duplicates
- Index on `processed_at` - for cleanup queries

**RLS Policy:** Service-role only (no user access)

---

## How Idempotency Works

### Step-by-Step Flow

```typescript
// 1. Webhook arrives from Polar
onPayload: async (payload) => {
  const eventId = payload.id  // Unique event ID from provider
  
  // 2. Call idempotency wrapper
  const result = await processWebhookIdempotent(
    eventId,
    'polar',
    payload.type,
    async () => {
      // 3. Your business logic (only runs if not duplicate)
      await updateSubscription(payload.data)
      await sendNotification(payload.data)
    }
  )
  
  // 4. Check result
  if (result.skipped) {
    console.log('Duplicate webhook, already processed')
  } else {
    console.log('Webhook processed successfully')
  }
}
```

### What Happens Internally

```typescript
export async function processWebhookIdempotent(
  eventId: string,
  provider: WebhookProvider,
  eventType: string,
  handler: () => Promise<void>,
  payload?: Record<string, any>
): Promise<{ processed: boolean; skipped: boolean }> {
  
  // Step 1: Check if already processed
  const alreadyProcessed = await isWebhookProcessed(eventId, provider)
  
  if (alreadyProcessed) {
    // Duplicate! Skip processing
    return { processed: false, skipped: true }
  }
  
  // Step 2: Execute handler
  await handler()
  
  // Step 3: Mark as processed (only after successful execution)
  await markWebhookProcessed(eventId, provider, eventType, payload)
  
  return { processed: true, skipped: false }
}
```

### Key Guarantees

1. **Atomic Check-and-Process**: The unique index on `(event_id, provider)` ensures database-level uniqueness
2. **Fail-Safe**: If handler throws, event is NOT marked as processed (will retry)
3. **Audit Trail**: All processed events are logged with timestamps
4. **Multi-Provider**: Same event ID from different providers won't conflict

---

## Integration Guide

### Adding Idempotency to a New Webhook

#### Step 1: Import the Utility

```typescript
import { processWebhookIdempotent } from '~~/server/utils/webhookIdempotency'
// Or from layers:
import { processWebhookIdempotent } from '../../server/utils/webhookIdempotency'
```

#### Step 2: Wrap Your Handler

**Before (no idempotency):**
```typescript
webhooks({
  secret: process.env.WEBHOOK_SECRET,
  onPayload: async (payload) => {
    // ❌ DANGEROUS: May run multiple times for same event
    await updateDatabase(payload)
    await sendEmail(payload)
  }
})
```

**After (with idempotency):**
```typescript
webhooks({
  secret: process.env.WEBHOOK_SECRET,
  onPayload: async (payload) => {
    const eventId = payload.id || `${payload.type}-${payload.timestamp}`
    
    // ✅ SAFE: Guaranteed to run only once per event
    await processWebhookIdempotent(
      eventId,
      'your-provider',  // Add to WebhookProvider type if new
      payload.type,
      async () => {
        await updateDatabase(payload)
        await sendEmail(payload)
      },
      { type: payload.type }  // Optional: store for debugging
    )
  }
})
```

#### Step 3: Add Provider Type (if new)

If adding a new provider, update the type in `server/utils/webhookIdempotency.ts`:

```typescript
export type WebhookProvider = 'stripe' | 'polar' | 'resend' | 'github' | 'custom' | 'your-new-provider'
```

### Complete Example: Resend Email Webhooks

```typescript
// server/api/webhooks/resend.post.ts
import { defineEventHandler, readBody, getHeader, createError } from 'h3'
import { processWebhookIdempotent } from '~~/server/utils/webhookIdempotency'

export default defineEventHandler(async (event) => {
  // 1. Verify signature (Resend-specific)
  const signature = getHeader(event, 'resend-signature')
  const body = await readBody(event)
  
  if (!verifyResendSignature(body, signature)) {
    throw createError({ statusCode: 401, message: 'Invalid signature' })
  }
  
  // 2. Process with idempotency
  const result = await processWebhookIdempotent(
    body.id,           // Resend event ID
    'resend',          // Provider
    body.type,         // e.g., 'email.delivered', 'email.bounced'
    async () => {
      // 3. Your business logic
      switch (body.type) {
        case 'email.delivered':
          await logEmailDelivered(body.data)
          break
        case 'email.bounced':
          await handleBounce(body.data)
          break
        case 'email.complained':
          await handleComplaint(body.data)
          break
      }
    }
  )
  
  return { received: true, processed: result.processed }
})
```

---

## Current Webhooks

### Payment Webhooks

| Provider | Endpoint | Events Handled | Uses Idempotency |
|----------|----------|----------------|------------------|
| **Polar** | `/api/auth/polar/webhook` (via Better Auth) | `subscription.*`, `order.*`, `customer.*`, `checkout.*` | ✅ Yes |
| **Stripe** | `/api/auth/stripe/webhook` (via Better Auth) | `customer.subscription.*`, `invoice.*`, `checkout.*` | ⚠️ Partial (Better Auth internal) |

### Polar Webhook Handler

**File:** `server/utils/polar.ts`

```typescript
webhooks({
  secret: runtimeConfig.polarWebhookSecret,
  onPayload: async (payload) => {
    const eventId = (payload as any).id || `${payload.type}-${payload.timestamp}`
    
    await processWebhookIdempotent(
      eventId,
      'polar',
      payload.type || 'unknown',
      async () => {
        await addPaymentLog(payload.type, payload.data)
      }
    )
  }
})
```

**Events processed:**
- `subscription.created` - Sync subscription to local DB
- `subscription.updated` - Update subscription status
- `subscription.canceled` - Handle cancellation
- `order.paid` - Process one-time purchases
- `customer.created` - Link Polar customer to user
- `customer.updated` - Update customer info

### Stripe Webhook Handler

**File:** `server/utils/stripe.ts`

Stripe webhooks are handled by Better Auth's `@better-auth/stripe` plugin, which provides callback hooks:

```typescript
stripe({
  stripeWebhookSecret: runtimeConfig.stripeWebhookSecret,
  subscription: {
    onSubscriptionComplete: async ({ subscription }) => {
      await addPaymentLog('subscription_created', subscription)
    },
    onSubscriptionUpdate: async ({ subscription }) => {
      await addPaymentLog('subscription_updated', subscription)
    },
    onSubscriptionCancel: async ({ subscription }) => {
      await addPaymentLog('subscription_canceled', subscription)
    }
  }
})
```

**Note:** Better Auth's Stripe plugin handles signature verification internally. Idempotency is partially handled but not using our custom system (the plugin abstracts event IDs).

### Future Webhooks

| Provider | Purpose | Status |
|----------|---------|--------|
| Resend | Email delivery status | Planned |
| GitHub | Repository events | Planned |
| Custom | Internal service events | As needed |

---

## Best Practices

### ✅ DO

1. **Always use idempotency for side effects**
   ```typescript
   // Good: Wrapped in idempotency
   await processWebhookIdempotent(eventId, 'polar', type, async () => {
     await db.insert(...)
     await sendEmail(...)
   })
   ```

2. **Extract event ID from payload**
   ```typescript
   // Most providers include a unique ID
   const eventId = payload.id || payload.event_id || payload.eventId
   ```

3. **Use fallback for missing IDs**
   ```typescript
   // Fallback: combine type + timestamp
   const eventId = payload.id || `${payload.type}-${payload.timestamp}`
   ```

4. **Log skipped duplicates**
   ```typescript
   if (result.skipped) {
     console.log(`Duplicate ${provider} webhook ${eventId}, skipping`)
   }
   ```

5. **Keep handlers fast**
   - Acknowledge webhook quickly (return 200)
   - Queue heavy processing for background jobs

### ❌ DON'T

1. **Don't skip idempotency for "safe" operations**
   ```typescript
   // Bad: Even reads can cause issues if they trigger side effects
   onPayload: async (payload) => {
     await updateLastSeen(payload.customerId)  // Might send notifications!
   }
   ```

2. **Don't mark as processed before handler completes**
   ```typescript
   // Bad: If handler fails, event won't be retried
   await markWebhookProcessed(eventId, provider, type)
   await handler()  // If this fails, we've lost the event!
   ```

3. **Don't use mutable state for idempotency**
   ```typescript
   // Bad: In-memory state doesn't survive restarts
   const processedEvents = new Set()
   if (processedEvents.has(eventId)) return
   ```

4. **Don't ignore webhook errors**
   ```typescript
   // Bad: Swallowing errors prevents retries
   try {
     await handler()
   } catch (e) {
     console.log('Error, ignoring')  // Event is lost!
   }
   ```

---

## Testing Webhooks

### Local Development

#### Polar Webhooks

```bash
# Use ngrok to expose local server
ngrok http 3000

# Configure webhook URL in Polar dashboard:
# https://your-ngrok-url.ngrok.io/api/auth/polar/webhook
```

#### Stripe Webhooks

```bash
# Use Stripe CLI
stripe listen --forward-to localhost:3000/api/auth/stripe/webhook

# The CLI provides a webhook signing secret for local testing
```

### Unit Testing

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock dependencies
vi.mock('../../server/utils/db', () => ({
  useDB: vi.fn()
}))

describe('Webhook Handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  it('should skip duplicate webhooks', async () => {
    // Mock: event already processed
    const mockDb = {
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ eventId: 'evt_123' }])
    }
    
    const handler = vi.fn()
    const { processWebhookIdempotent } = await import('../../server/utils/webhookIdempotency')
    
    const result = await processWebhookIdempotent('evt_123', 'stripe', 'test', handler)
    
    expect(result.skipped).toBe(true)
    expect(handler).not.toHaveBeenCalled()
  })
})
```

### Manual Testing

```bash
# Test the process-expired endpoint (uses webhook-like pattern)
curl -X POST http://localhost:3000/api/billing/process-expired

# Check processed webhooks in database
# Via Supabase MCP or Drizzle Studio
```

---

## Troubleshooting

### "Duplicate webhook" but handler didn't run

**Cause:** A previous attempt marked the event as processed, but the handler failed silently.

**Fix:** Check the `processed_webhook` table for the event and investigate logs.

```sql
SELECT * FROM processed_webhook 
WHERE event_id = 'evt_xxx' AND provider = 'polar';
```

### Webhook keeps retrying

**Cause:** Handler is throwing an error, so event is never marked as processed.

**Fix:** Check server logs for errors. The idempotency system intentionally doesn't mark failed events.

### Missing webhook events

**Cause:** Signature verification failing, or webhook URL misconfigured.

**Fix:** 
1. Check webhook secret matches provider dashboard
2. Verify URL is accessible from provider's servers
3. Check for CORS or firewall issues

### Cleanup old records

The `processed_webhook` table can grow large. Run periodic cleanup:

```typescript
import { cleanupOldWebhookRecords } from '~~/server/utils/webhookIdempotency'

// In a cron job or admin endpoint
await cleanupOldWebhookRecords(30)  // Keep 30 days
```

---

## Key Files

| File | Purpose |
|------|---------|
| `server/utils/webhookIdempotency.ts` | Idempotency utilities |
| `server/database/schema/webhook.ts` | Database schema |
| `server/utils/polar.ts` | Polar webhook handler |
| `server/utils/stripe.ts` | Stripe webhook handler |
| `supabase/migrations/0006_faithful_darkhawk.sql` | Migration with RLS |
| `tests/unit/webhook-idempotency.test.ts` | Unit tests |

---

## Webhook Creation Workflow

This section provides a step-by-step workflow for creating new webhook handlers. Use this as a checklist regardless of which IDE or AI assistant you're using.

### Step 1: Identify the Provider

Determine which external service you're integrating:

| Provider | Use Case |
|----------|----------|
| `stripe` | Payment processing |
| `polar` | Payment processing |
| `resend` | Email delivery status |
| `github` | Repository events |
| `custom` | Internal services |

If the provider is **new**, add it to the `WebhookProvider` type:

```typescript
// server/utils/webhookIdempotency.ts
export type WebhookProvider = 'stripe' | 'polar' | 'resend' | 'github' | 'custom' | 'your-new-provider'
```

### Step 2: Create the Webhook Endpoint

Create a new API route for the webhook:

```typescript
// server/api/webhooks/[provider].post.ts
import { defineEventHandler, readBody, getHeader, createError } from 'h3'
import { processWebhookIdempotent } from '~~/server/utils/webhookIdempotency'

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  
  // Step 2a: Verify signature (provider-specific)
  const signature = getHeader(event, 'x-webhook-signature')
  if (!verifySignature(body, signature, process.env.WEBHOOK_SECRET)) {
    throw createError({ statusCode: 401, message: 'Invalid signature' })
  }
  
  // Step 2b: Extract unique event ID
  const eventId = body.id || body.event_id || `${body.type}-${Date.now()}`
  
  // Step 2c: ALWAYS use idempotency wrapper
  const result = await processWebhookIdempotent(
    eventId,
    'your-provider',
    body.type,
    async () => {
      // Your business logic here
      // This will only run ONCE per event ID
      await handleEvent(body)
    }
  )
  
  return { received: true, processed: result.processed }
})
```

### Step 3: Implement Business Logic

Inside the idempotency wrapper, implement your event handling:

```typescript
async function handleEvent(payload: WebhookPayload) {
  switch (payload.type) {
    case 'event.created':
      await handleCreated(payload.data)
      break
    case 'event.updated':
      await handleUpdated(payload.data)
      break
    case 'event.deleted':
      await handleDeleted(payload.data)
      break
    default:
      console.log(`Unhandled event type: ${payload.type}`)
  }
}
```

### Step 4: Document the Webhook

Add your webhook to the "Current Webhooks" section in this document:

```markdown
| **YourProvider** | `/api/webhooks/your-provider` | `event.*` | ✅ Yes |
```

### Step 5: Write Tests

Create unit tests for your webhook handler:

```typescript
// tests/unit/your-webhook.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../server/utils/db', () => ({
  useDB: vi.fn()
}))

describe('Your Webhook Handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  it('should skip duplicate events', async () => {
    // Mock: event already processed
    const mockDb = {
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ eventId: 'evt_123' }])
    }
    
    const handler = vi.fn()
    const { processWebhookIdempotent } = await import('../../server/utils/webhookIdempotency')
    
    const result = await processWebhookIdempotent('evt_123', 'your-provider', 'test', handler)
    
    expect(result.skipped).toBe(true)
    expect(handler).not.toHaveBeenCalled()
  })

  it('should process new events', async () => {
    // Mock: event not yet processed
    const mockDb = {
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
      insert: vi.fn().mockReturnThis(),
      values: vi.fn().mockResolvedValue({})
    }
    
    const handler = vi.fn().mockResolvedValue(undefined)
    const { processWebhookIdempotent } = await import('../../server/utils/webhookIdempotency')
    
    const result = await processWebhookIdempotent('evt_456', 'your-provider', 'test', handler)
    
    expect(result.processed).toBe(true)
    expect(handler).toHaveBeenCalled()
  })
})
```

### Step 6: Configure Provider

Set up the webhook in the provider's dashboard:

1. **URL**: `https://your-domain.com/api/webhooks/your-provider`
2. **Secret**: Generate and store in `.env` as `YOUR_PROVIDER_WEBHOOK_SECRET`
3. **Events**: Select which events to receive

### Workflow Checklist

Use this checklist when creating any new webhook:

- [ ] Provider added to `WebhookProvider` type (if new)
- [ ] Webhook endpoint created in `server/api/webhooks/`
- [ ] Signature verification implemented
- [ ] **Idempotency wrapper used** (`processWebhookIdempotent`)
- [ ] Business logic implemented inside wrapper
- [ ] Webhook documented in this file
- [ ] Unit tests written
- [ ] Provider dashboard configured
- [ ] Environment variables added to `.env.example`

### IDE Workflow File

For Windsurf/Cascade users, a workflow file is available at:
`.windsurf/workflows/create-webhook.md`

Use `/create-webhook` slash command to access it.

---

## Related Documentation

- [Billing](./03-billing.md) - Payment integration details
- [Database](./02-database.md) - Schema definitions
- [Audit Logging](./04-audit-logging.md) - Event logging patterns

---

## ⚠️ IMPORTANT: For Future Developers and LLMs

**When creating any new webhook handler, ALWAYS:**

1. **Use the idempotency wrapper** - `processWebhookIdempotent()`
2. **Extract a unique event ID** from the payload
3. **Add the provider** to `WebhookProvider` type if new
4. **Document the webhook** in this file under "Current Webhooks"
5. **Write tests** for the handler

**Never process webhooks without idempotency protection!**

```typescript
// ✅ CORRECT PATTERN - Always use this
await processWebhookIdempotent(eventId, provider, eventType, async () => {
  // Your handler logic here
})

// ❌ WRONG - Never do this
await yourHandlerLogic()  // No idempotency protection!
```
