# Database

This document covers the database architecture, schema definitions, and ORM usage with Drizzle.

## Table of Contents

- [Overview](#overview)
- [Connection Management](#connection-management)
- [Schema Definitions](#schema-definitions)
- [Query Patterns](#query-patterns)
- [Migrations](#migrations)
- [Key Files](#key-files)

---

## Overview

The application uses:

- **PostgreSQL** as the primary database
- **Drizzle ORM** for type-safe database access
- **Singleton pattern** for connection pooling in Node.js deployments

---

## Connection Management

### Database Connection

**File:** `server/utils/db.ts`

```typescript
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from '../database/schema'
import { getPgPool } from './drivers'

const createDB = (dbSchema?: typeof schema) => {
  return drizzle({ client: getPgPool(), schema: dbSchema })
}

let db: ReturnType<typeof createDB>

// Singleton pattern for node-server preset
export const getDB = () => {
  if (runtimeConfig.preset == 'node-server') {
    if (!db) {
      db = createDB()
    }
    return db
  } else {
    return createDB()  // New instance for edge/workers
  }
}

// Get DB with schema for relational queries
export const useDB = async (event?: H3Event) => {
  if (event && event.context.db) {
    return event.context.db  // Reuse from context
  }
  const dbInstance = createDB(schema)
  if (event) {
    event.context.db = dbInstance  // Cache in context
  }
  return dbInstance
}
```

### PostgreSQL Pool

**File:** `server/utils/drivers.ts`

```typescript
import pg from 'pg'

const createPgPool = () => new pg.Pool({
  connectionString: runtimeConfig.databaseUrl,
  max: 90,
  idleTimeoutMillis: 30000
})

let pgPool: pg.Pool

export const getPgPool = () => {
  if (runtimeConfig.preset == 'node-server') {
    if (!pgPool) {
      pgPool = createPgPool()  // Singleton
    }
    return pgPool
  } else {
    return createPgPool()  // New pool per request (edge)
  }
}
```

---

## Schema Definitions

### Schema Index

**File:** `server/database/schema/index.ts`

```typescript
export * from './auditLog'
export * from './auth'
```

### User Schema

**File:** `server/database/schema/auth.ts`

```typescript
import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

export const user = pgTable('user', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  role: text('role'),                          // 'admin' or null
  banned: boolean('banned').default(false),
  banReason: text('ban_reason'),
  banExpires: timestamp('ban_expires'),
  stripeCustomerId: text('stripe_customer_id'),
  polarCustomerId: text('polar_customer_id')
})
```

### Account Schema (OAuth)

```typescript
export const account = pgTable('account', {
  id: uuid('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),  // 'github', 'google', 'credential'
  userId: uuid('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),  // For email/password auth
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').$onUpdate(() => new Date()).notNull()
})
```

### Verification Schema

```typescript
export const verification = pgTable('verification', {
  id: uuid('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull()
})
```

### Subscription Schema

```typescript
export const subscription = pgTable('subscription', {
  id: uuid('id').primaryKey(),
  plan: text('plan').notNull(),                     // 'pro-monthly', 'pro-yearly'
  referenceId: text('reference_id').notNull(),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  status: text('status').default('incomplete'),     // 'active', 'trialing', 'canceled'
  periodStart: timestamp('period_start'),
  periodEnd: timestamp('period_end'),
  trialStart: timestamp('trial_start'),
  trialEnd: timestamp('trial_end'),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false),
  seats: integer('seats')
})
```

### Audit Log Schema

**File:** `server/database/schema/auditLog.ts`

```typescript
export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
  category: text('category').notNull(),   // 'auth', 'email', 'payment', 'file'
  action: text('action').notNull(),        // e.g., 'login', 'upload'
  targetType: text('target_type'),         // 'user', 'email', 'file'
  targetId: text('target_id'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  status: text('status').notNull().default('success'),
  details: text('details'),                // JSON string with additional data
  createdAt: timestamp('created_at').notNull().$default(() => new Date())
})
```

### Processed Webhook Schema (Idempotency)

**File:** `server/database/schema/webhook.ts`

This is a **custom schema** (not part of Better Auth) for webhook idempotency tracking.

```typescript
export const processedWebhook = pgTable('processed_webhook', {
  id: text('id').primaryKey(),
  eventId: text('event_id').notNull(),      // Unique event ID from provider
  provider: text('provider').notNull(),      // 'stripe', 'polar', 'resend', etc.
  eventType: text('event_type').notNull(),   // e.g., 'subscription.created'
  payload: jsonb('payload'),                 // Optional: store event payload
  processedAt: timestamp('processed_at').defaultNow().notNull()
})
```

**Purpose:** Prevents duplicate webhook processing by tracking which events have already been handled.

**RLS Policy:** Service-role only access (no user access needed).

**Indexes:**
- Unique index on `(event_id, provider)` for fast duplicate detection
- Index on `processed_at` for cleanup queries

**Usage:**
```typescript
import { processWebhookIdempotent } from '~~/server/utils/webhookIdempotency'

// In webhook handler
const result = await processWebhookIdempotent(
  eventId,
  'polar',
  'subscription.created',
  async () => {
    // Your webhook processing logic
  }
)

if (result.skipped) {
  console.log('Duplicate webhook, already processed')
}
```

**Supported Providers:** `stripe`, `polar`, `resend`, `github`, `custom`

---

## Query Patterns

### Basic Queries

```typescript
const db = await useDB(event)

// Select all users
const users = await db.select().from(user)

// Select with condition
const adminUsers = await db.select()
  .from(user)
  .where(eq(user.role, 'admin'))

// Select with ordering and limit
const recentUsers = await db.select()
  .from(user)
  .orderBy(desc(user.createdAt))
  .limit(10)
```

### Insert

```typescript
const [newUser] = await db.insert(user)
  .values({
    id: uuidv7(),
    name: 'John Doe',
    email: 'john@example.com'
  })
  .returning()
```

### Update

```typescript
await db.update(user)
  .set({ role: 'admin' })
  .where(eq(user.id, userId))
```

### Delete

```typescript
await db.delete(user)
  .where(eq(user.id, userId))
```

---

## Migrations

### Drizzle Config

**File:** `server/database/drizzle.config.ts`

```typescript
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/database/schema/index.ts',
  out: './supabase/migrations',
  dbCredentials: {
    url: process.env.NUXT_DATABASE_URL!
  }
})
```

> **Note:** Migrations are output to `supabase/migrations/` to integrate with local Supabase development.

### Running Migrations

```bash
# Generate migration from schema changes
npx drizzle-kit generate

# Apply migrations
npx drizzle-kit migrate

# Push schema directly (development)
npx drizzle-kit push

# Open Drizzle Studio
npx drizzle-kit studio
```

### Generating Auth Schema

The Better Auth schema is generated automatically:

```bash
npm run auth:schema
```

---

## Key Files

| File | Purpose |
|------|---------|
| `server/utils/db.ts` | Database connection utilities |
| `server/utils/drivers.ts` | PostgreSQL pool management |
| `server/database/schema/index.ts` | Schema exports |
| `server/database/schema/auth.ts` | User, account, subscription schemas |
| `server/database/schema/auditLog.ts` | Audit log schema |
| `server/database/schema/webhook.ts` | Webhook idempotency tracking schema |
| `server/utils/webhookIdempotency.ts` | Webhook idempotency utilities |
| `server/database/drizzle.config.ts` | Drizzle Kit configuration |

---

## Type Inference

Drizzle provides automatic type inference:

**File:** `shared/utils/types.ts`

```typescript
import type { user } from '~~/server/database/schema'

// Infer select types from schema
export type User = typeof user.$inferSelect
```

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Authentication](./01-authentication.md) - Auth schema usage
- [Authorization](./01b-authorization.md) - RLS and database access patterns

---

## External Resources

- [Drizzle ORM Documentation](https://orm.drizzle.team/)
- [Drizzle Kit (Migrations)](https://orm.drizzle.team/kit-docs/overview)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/)
