# Caching and Drivers

This document covers the caching system, database drivers, and external service integrations.

## Table of Contents

- [Overview](#overview)
- [Cache Client](#cache-client)
- [PostgreSQL Driver](#postgresql-driver)
- [Resend Email](#resend-email)
- [Error Handling & Fallbacks](#error-handling--fallbacks)
- [Key Files](#key-files)

---

## Overview

The drivers module (`server/utils/drivers.ts`) provides:

- **Cache client** with Redis → hubKV → in-memory fallback chain
- **PostgreSQL connection pool** with Cloudflare Hyperdrive support
- **Resend email client** for transactional emails
- **Graceful degradation** when Redis is unavailable

---

## Cache Client

The cache client is used for:
- Session storage (Better Auth secondary storage)
- Rate limiting (file upload limits)
- Temporary data caching

### Fallback Chain

The cache client uses a three-tier fallback strategy:

| Priority | Backend | When Used | Persistence |
|----------|---------|-----------|-------------|
| 1 | **Redis** | node-server preset with NUXT_REDIS_URL | Persistent, distributed |
| 2 | **hubKV** | Cloudflare Workers with @nuxthub/core | Persistent, edge-distributed |
| 3 | **In-memory** | Dev fallback when Redis unavailable | Process lifetime only |

### Redis Client

```typescript
import Redis from 'ioredis'

let redisClient: Redis | undefined
let redisDisabled = false

const getRedisClient = () => {
  // Skip if Redis was disabled due to connection failure
  if (redisDisabled) {
    return undefined
  }
  if (redisClient) {
    return redisClient
  }
  
  // Only create client if preset is node-server AND redisUrl is configured
  if (runtimeConfig.preset === 'node-server' && runtimeConfig.redisUrl) {
    redisClient = new Redis(runtimeConfig.redisUrl)
    // Handle connection errors - disable Redis if unavailable
    redisClient.on('error', (err) => {
      if (err.message?.includes('ECONNREFUSED')) {
        console.warn('[Redis] Connection refused, disabling Redis and using fallback')
        redisDisabled = true
        redisClient?.disconnect()
        redisClient = undefined
      }
    })
    return redisClient
  }
  
  return undefined
}
```

### In-Memory Cache (Development Fallback)

```typescript
// Simple Map-based cache - only activates when Redis AND hubKV unavailable
const memoryCache = new Map<string, { value: string; expires?: number }>()

const memGet = (key: string) => {
  const entry = memoryCache.get(key)
  if (!entry) return null
  if (entry.expires && Date.now() > entry.expires) {
    memoryCache.delete(key)
    return null
  }
  return entry.value
}

const memSet = (key: string, value: string, ttl?: number) => {
  memoryCache.set(key, { 
    value, 
    expires: ttl ? Date.now() + ttl * 1000 : undefined 
  })
}

const memDel = (key: string) => memoryCache.delete(key)
```

> **⚠️ Limitations of in-memory cache:**
> - Process-scoped: Lost on server restart
> - Single-process: Won't sync across multiple workers
> - Not for production: Only use for local development

### Cache Client Interface

```typescript
export const cacheClient = {
  get: async (key: string) => {
    const client = getRedisClient()
    if (client) {
      try {
        return await client.get(key)
      } catch (error) {
        // Fall back to hubKV on error
      }
    }
    
    // Fallback to hubKV if available, otherwise in-memory cache
    if (typeof hubKV !== 'undefined') {
      const value = await hubKV().get(key)
      return value ? JSON.stringify(value) : null
    }
    return memGet(key)
  },
  
  set: async (key: string, value: string, ttl?: number) => {
    const client = getRedisClient()
    if (client) {
      try {
        if (ttl) {
          await client.set(key, value, 'EX', ttl)
        } else {
          await client.set(key, value)
        }
        return
      } catch (error) {
        // Fall through to fallback
      }
    }
    
    // Fallback to hubKV if available, otherwise in-memory cache
    if (typeof hubKV !== 'undefined') {
      if (ttl) {
        await hubKV().set(key, value, { ttl })
      } else {
        await hubKV().set(key, value)
      }
    } else {
      memSet(key, value, ttl)
    }
  },
  
  delete: async (key: string) => {
    const client = getRedisClient()
    if (client) {
      try {
        await client.del(key)
        return
      } catch (error) {
        // Fall through to fallback
      }
    }
    
    // Fallback to hubKV if available, otherwise in-memory cache
    if (typeof hubKV !== 'undefined') {
      await hubKV().del(key)
    } else {
      memDel(key)
    }
  }
}
```

### Configuration

```env
# Redis URL (required for node-server preset)
NUXT_REDIS_URL=redis://127.0.0.1:6379

# Or use managed Redis in production
NUXT_REDIS_URL=redis://user:password@your-redis-host:6379
```

### Usage with Better Auth

```typescript
// server/utils/auth.ts
export const createBetterAuth = () => betterAuth({
  // ...
  secondaryStorage: cacheClient  // Redis-backed session cache
})
```

---

## PostgreSQL Driver

### Connection Pool

```typescript
import pg from 'pg'

const getDatabaseUrl = () => {
  // Support Cloudflare Hyperdrive for edge deployments
  const hyperdrive = process.env.HYPERDRIVE as Hyperdrive | undefined
  
  if (runtimeConfig.preset == 'node-server') {
    return runtimeConfig.databaseUrl
  } else {
    return hyperdrive?.connectionString || runtimeConfig.databaseUrl
  }
}

const createPgPool = () => new pg.Pool({
  connectionString: getDatabaseUrl(),
  max: 90,                    // Maximum connections
  idleTimeoutMillis: 30000    // Close idle connections after 30s
})

let pgPool: pg.Pool

export const getPgPool = () => {
  if (runtimeConfig.preset == 'node-server') {
    // Singleton for Node.js server
    if (!pgPool) {
      pgPool = createPgPool()
    }
    return pgPool
  } else {
    // New pool per request for edge/workers
    return createPgPool()
  }
}
```

### Configuration

```env
# Direct PostgreSQL connection
NUXT_DATABASE_URL=postgresql://user:password@localhost:5432/database

# Cloudflare Hyperdrive (edge deployments)
NUXT_CF_HYPERDRIVE_ID=your-hyperdrive-id
```

---

## Resend Email

### Client Setup

```typescript
import { Resend } from 'resend'

export const resendInstance = new Resend(runtimeConfig.resendApiKey)
```

### Configuration

```env
NUXT_RESEND_API_KEY=re_...
NUXT_APP_NOTIFY_EMAIL=noreply@yourdomain.com
```

### Usage

```typescript
// In auth.ts for verification emails
const response = await resendInstance.emails.send({
  from: `${siteBrand().name} <${runtimeConfig.public.appNotifyEmail}>`,
  to: user.email,
  subject: 'Verify your email address',
  text: `Click the link to verify your email: ${url}`
})

if (response.error) {
  console.error(`Failed to send email: ${response.error.message}`)
  throw createError({ statusCode: 500, statusMessage: 'Internal Server Error' })
}
```

---

## Error Handling & Fallbacks

### Cache Fallback Strategy

The cache client implements graceful degradation:

1. **Try Redis first** (if configured and not disabled)
2. **On ECONNREFUSED**, disable Redis for process lifetime
3. **On any error**, log to audit log with category `infra`
4. **Fall back to hubKV()** (if @nuxthub/core loaded)
5. **Fall back to in-memory** (development only)

### Environment Behavior Summary

| Scenario | Behavior |
|----------|----------|
| **Production with Redis** | Normal Redis operations, in-memory never activates |
| **Production Redis failure** | Logged to audit_log, falls back gracefully |
| **Cloudflare Workers** | Uses hubKV, in-memory never activates |
| **Dev without Redis** | In-memory cache (process lifetime only) |

---

## Deployment Presets

### Node.js Server (`node-server`)

```env
NUXT_NITRO_PRESET=node-server
NUXT_DATABASE_URL=postgresql://...
NUXT_REDIS_URL=redis://...
```

- Singleton PostgreSQL pool
- Singleton Redis client
- Direct database connections

### Cloudflare Workers

```env
NUXT_NITRO_PRESET=cloudflare-pages
NUXT_CF_HYPERDRIVE_ID=...
```

- Hyperdrive for database pooling
- hubKV for caching (no Redis)
- Per-request connections

---

## Key Files

| File | Purpose |
|------|---------|
| `server/utils/drivers.ts` | Cache client, PostgreSQL pool, Resend |
| `server/utils/db.ts` | Database connection utilities |
| `server/utils/runtimeConfig.ts` | Environment configuration |
| `nuxt.config.ts` | Hyperdrive bindings |

---

## Monitoring

### Redis Health

Monitor Redis failures in the event log, or search System → Activity for `redis`:

```sql
SELECT e.at, e.action, w.error FROM activity_event e LEFT JOIN activity_words w ON w.event_id = e.id
WHERE e.action LIKE 'redis_%_failed'
ORDER BY e.at DESC;
```

### Connection Pool Stats

```typescript
// Get pool statistics
const pool = getPgPool()
console.log({
  totalCount: pool.totalCount,
  idleCount: pool.idleCount,
  waitingCount: pool.waitingCount
})
```

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Database](./02-database.md) - ORM and queries
- [Configuration](./08-configuration.md) - Environment setup
- [Traceability](./69-traceability.md) - Infrastructure logging
