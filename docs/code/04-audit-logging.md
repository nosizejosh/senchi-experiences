# Audit Logging

> New code writes events with `trace()`: [69 Traceability](69-traceability.md) (D402). `logAuditEvent()` below still works, and leaves an event too. This page goes when its callers have moved (#989, slice 5).

This document covers the centralized audit logging system used throughout the application for tracking user actions, system events, and debugging.

## Table of Contents

- [Overview](#overview)
- [Audit Logger](#audit-logger)
- [Event Categories](#event-categories)
- [Usage Examples](#usage-examples)
- [Database Schema](#database-schema)
- [Viewing Audit Logs](#viewing-audit-logs)
- [Key Files](#key-files)

---

## Overview

The audit logging system provides:

- **Centralized event tracking** across all modules
- **Structured logging** with consistent fields
- **Database persistence** for compliance and debugging
- **Admin UI** for viewing logs at `/:tenant_slug/system`

---

## Audit Logger

**File:** `server/utils/auditLogger.ts`

```typescript
import { auditLog } from '../database/schema'
import { getDB } from './db'

interface AuditLogEntry {
  userId?: string
  category: string
  action: string
  targetType?: string
  targetId?: string
  ipAddress?: string
  userAgent?: string
  status?: 'success' | 'failure' | 'pending'
  details?: string
}

export async function logAuditEvent(entry: AuditLogEntry) {
  try {
    const db = getDB()
    await db.insert(auditLog).values({
      userId: entry.userId,
      category: entry.category,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      status: entry.status || 'success',
      details: entry.details
    })
  } catch (error) {
    // Never throw - audit logging should not break the main flow
    console.error('[AuditLogger] Failed to log event:', error)
  }
}
```

---

## Event Categories

### Authentication (`auth`)

Logged by: `server/utils/auth.ts`

| Action | Description |
|--------|-------------|
| `/sign-in/email` | Email/password login |
| `/sign-up/email` | New user registration |
| `/forget-password` | Password reset request |
| `/reset-password` | Password reset completion |
| `/callback/:provider` | Social login callback |

### Email (`email`)

| Action | Description |
|--------|-------------|
| `reset_password` | Password reset email sent |
| `verification` | Email verification sent |

### Payments (`payment`)

| Action | Description |
|--------|-------------|
| `trial_start:pro-monthly` | Free trial started |
| `subscription_created:pro-yearly` | Subscription created |
| `subscription_canceled:pro-monthly` | Subscription canceled |

### Infrastructure (`infra`)

| Action | Description |
|--------|-------------|
| `redis_get_failed` | Redis GET operation failed |
| `redis_set_failed` | Redis SET operation failed |

---

## Usage Examples

### Basic Usage

```typescript
import { logAuditEvent } from '~~/server/utils/auditLogger'

// Simple event
await logAuditEvent({
  category: 'custom',
  action: 'user_action',
  status: 'success'
})

// With user context
await logAuditEvent({
  userId: user.id,
  category: 'custom',
  action: 'profile_updated',
  targetType: 'user',
  targetId: user.id,
  status: 'success',
  details: JSON.stringify({ fieldsUpdated: ['name', 'email'] })
})
```

### In API Endpoints

```typescript
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  
  try {
    // ... perform action ...
    
    await logAuditEvent({
      userId: user.id,
      category: 'custom',
      action: 'resource_created',
      targetType: 'resource',
      targetId: resource.id,
      ipAddress: getRequestIP(event),
      userAgent: getHeader(event, 'user-agent'),
      status: 'success'
    })
    
    return { success: true }
  } catch (error) {
    await logAuditEvent({
      userId: user.id,
      category: 'custom',
      action: 'resource_created',
      status: 'failure',
      details: error.message
    })
    throw error
  }
})
```

---

## Database Schema

**File:** `server/database/schema/auditLog.ts`

```typescript
export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id'),
  category: text('category').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  status: text('status').notNull().default('success'),
  details: text('details'),
  createdAt: timestamp('created_at').notNull().$default(() => new Date())
})
```

---

## Viewing Audit Logs

### Admin UI

The audit log is viewable in the System Maintenance section:
```
/:tenant_slug/system
```

Features:
- Filter by category and status
- Search by action
- Pagination
- View IP address and timestamps

### API Endpoint

```
GET /api/admin/audit-logs
```

Query parameters:
- `page` - Page number (default: 1)
- `limit` - Items per page (default: 20, max: 100)
- `category` - Filter by category
- `status` - Filter by status (success, failure, pending)
- `search` - Search action field
- `startDate` / `endDate` - Date range filter

---

## Key Files

| File | Purpose |
|------|---------|
| `server/utils/auditLogger.ts` | Core logging function |
| `server/database/schema/auditLog.ts` | Database schema |
| `server/utils/auth.ts` | Auth event logging |
| `server/api/admin/audit-logs.get.ts` | API endpoint |
| `layers/settings/app/pages/[tenant_slug]/system/index.vue` | Admin UI |

---

## Best Practices

1. **Always log both success and failure** for important operations
2. **Include meaningful details** as JSON in the `details` field
3. **Use consistent action naming** within each category
4. **Never throw from logAuditEvent** - it catches errors internally
5. **Include request metadata** (IP, user agent) when available
6. **Use appropriate categories** for easier filtering

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Authentication](./01-authentication.md) - Auth logging
- [Payments](./03-billing.md) - Payment logging
- [Database](./02-database.md) - Schema details
- [Admin API](./05-admin-api.md) - AdminTable component
