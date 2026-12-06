# Middleware

This document covers the server middleware chain that processes all incoming requests.

## Table of Contents

- [Overview](#overview)
- [Middleware Chain](#middleware-chain)
- [Common Middleware](#common-middleware)
- [Auth Middleware](#auth-middleware)
- [Creating Custom Middleware](#creating-custom-middleware)
- [Key Files](#key-files)

---

## Overview

Server middleware in Nuxt/Nitro processes requests before they reach API handlers. Middleware files are executed in alphabetical order, so they're prefixed with numbers to control execution order.

```
Request → 0.common.ts → 1.auth.ts → API Handler → Response
```

---

## Middleware Chain

### Execution Order

1. **`0.common.ts`** - Request logging (all requests)
2. **`1.auth.ts`** - Admin route protection

### File Location

```
server/middleware/
├── 0.common.ts    # Access logging
└── 1.auth.ts      # Admin authorization
```

---

## Common Middleware

**File:** `server/middleware/0.common.ts`

This middleware logs all incoming requests with timing information.

```typescript
export default defineEventHandler(async (event) => {
  const start = performance.now()

  const { req, res } = event.node
  
  // Log after response is finished
  await res.on('finish', () => {
    const duration = Math.round(performance.now() - start)
    const statusCode = res.statusCode
    const method = req.method
    const url = req.url

    const timestamp = new Date().toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    
    // Access Log
    console.log(`[${timestamp}] ${method} ${url} ${statusCode} - ${duration}ms`)
  })
})
```

### Example Output

```
[12/28/2024, 14:30:45] GET /api/admin/list/user 200 - 45ms
[12/28/2024, 14:30:46] POST /api/file/upload 201 - 234ms
[12/28/2024, 14:30:47] GET /api/auth/session 200 - 12ms
```

---

## Auth Middleware

**File:** `server/middleware/1.auth.ts`

This middleware protects all `/api/admin/*` routes, requiring:
1. Authenticated user
2. Admin role

```typescript
import { requireAuth } from '~~/server/utils/auth'

export default defineEventHandler(async (event) => {
  const path = event.path

  // Only protect admin routes
  if (path?.startsWith('/api/admin')) {
    // Require authentication
    const user = await requireAuth(event)
    
    // Require admin role
    if (user.role !== 'admin') {
      throw createError({
        statusCode: 403,
        statusMessage: 'Forbidden',
        message: 'Admin access required.'
      })
    }
  }
})
```

### How `requireAuth` Works

**File:** `server/utils/auth.ts`

```typescript
export const requireAuth = async (event: H3Event) => {
  const session = await getAuthSession(event)
  
  if (!session || !session.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  // Save user to event context for later use
  event.context.user = session.user
  return session.user as User
}
```

### Protected Routes

All routes matching `/api/admin/*` are protected:

- `GET /api/admin/list/[tableName]` - List table data
- `GET /api/admin/count/[tableName]` - Count records
- `POST /api/admin/maintenance/*` - Maintenance operations

---

## Creating Custom Middleware

### Basic Structure

```typescript
// server/middleware/2.custom.ts
export default defineEventHandler(async (event) => {
  const path = event.path
  
  // Check if middleware should apply
  if (path?.startsWith('/api/some-path')) {
    // Perform checks or modifications
    
    // Option 1: Throw error to stop request
    if (someCondition) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Bad Request'
      })
    }
    
    // Option 2: Add data to event context
    event.context.customData = { /* ... */ }
    
    // Option 3: Modify headers
    setHeader(event, 'X-Custom-Header', 'value')
  }
  
  // Continue to next middleware/handler
})
```

### Example: Rate Limiting Middleware

```typescript
// server/middleware/2.ratelimit.ts
export default defineEventHandler(async (event) => {
  const path = event.path
  
  if (path?.startsWith('/api/')) {
    const ip = getRequestIP(event)
    const key = `ratelimit:${ip}`
    
    const count = await cacheClient.get(key)
    const requests = count ? parseInt(count) : 0
    
    if (requests > 100) {
      throw createError({
        statusCode: 429,
        statusMessage: 'Too Many Requests',
        message: 'Rate limit exceeded. Try again later.'
      })
    }
    
    await cacheClient.set(key, (requests + 1).toString(), 60)
  }
})
```

---

## Event Context

Middleware can add data to `event.context` for use in handlers:

```typescript
// In middleware
event.context.user = user
event.context.requestId = uuidv7()
event.context.startTime = Date.now()

// In API handler
export default defineEventHandler(async (event) => {
  const user = event.context.user
  const requestId = event.context.requestId
  
  // Use the context data
})
```

---

## Middleware vs API Handler Protection

### When to Use Middleware

- **Global concerns** (logging, rate limiting)
- **Route pattern matching** (all `/api/admin/*`)
- **Common validation** (auth, headers)

### When to Use Handler-Level Protection

- **Specific endpoints** only
- **Different auth requirements** per route
- **Request-specific validation**

```typescript
// Handler-level auth
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)  // Auth check in handler
  
  // ... rest of handler
})
```

---

## Key Files

| File | Purpose |
|------|---------|
| `server/middleware/0.common.ts` | Access logging |
| `server/middleware/1.auth.ts` | Admin route protection |
| `server/utils/auth.ts` | `requireAuth` helper |
| `server/utils/requirePermission.ts` | RBAC permission middleware |
| `layers/billing/server/utils/requirePlanFeature.ts` | Plan feature middleware |
| `layers/billing/server/utils/requirePlanLimit.ts` | Plan limit middleware |

---

## Debugging Middleware

### Logging

Add temporary logging to debug middleware:

```typescript
export default defineEventHandler(async (event) => {
  console.log('[Middleware] Path:', event.path)
  console.log('[Middleware] Method:', event.method)
  console.log('[Middleware] Headers:', getHeaders(event))
  
  // ... rest of middleware
})
```

### Order Verification

Verify middleware execution order:

```typescript
// 0.common.ts
console.log('[0.common] Executing')

// 1.auth.ts
console.log('[1.auth] Executing')
```

---

---

## Permission Middleware (4-Layer System)

The application uses a 4-layer permission system for protected routes:

### Layer 1: Plan Features

```typescript
// layers/billing/server/utils/requirePlanFeature.ts
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'

export default defineEventHandler(async (event) => {
  // Throws 403 if plan doesn't include 'api_access'
  await requirePlanFeature(event, 'api_access')
  
  // ... rest of handler
})
```

### Layer 2: Plan Limits

```typescript
// layers/billing/server/utils/requirePlanLimit.ts
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'

export default defineEventHandler(async (event) => {
  const currentProjects = await getProjectCount(event)
  
  // Throws 403 if limit exceeded
  await requirePlanLimit(event, 'maxProjects', currentProjects)
  
  // ... rest of handler
})
```

### Layer 3: RBAC Permissions

```typescript
// server/utils/requirePermission.ts
import { requirePermission } from '~/server/utils/requirePermission'

export default defineEventHandler(async (event) => {
  // Throws 403 if user doesn't have permission
  await requirePermission(event, { project: ['create'] })
  
  // ... rest of handler
})
```

### Layer 4: RLS (Database)

RLS is handled automatically by `createRLSClient()` - see [Authorization](./01b-authorization.md).

### Complete Example

```typescript
// server/api/projects/create.post.ts
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'
import { requirePermission } from '~/server/utils/requirePermission'
import { createRLSClient } from '~/server/utils/db-rls'

export default defineEventHandler(async (event) => {
  // Layer 1: Plan feature check
  await requirePlanFeature(event, 'api_access')
  
  // Layer 2: Plan limit check
  const currentProjects = 5 // Get from DB
  await requirePlanLimit(event, 'maxProjects', currentProjects)
  
  // Layer 3: RBAC check
  await requirePermission(event, { project: ['create'] })
  
  // Layer 4: RLS-aware database access
  const client = await createRLSClient(event)
  const project = await client.rls(tx => 
    tx.insert(schema.project).values({ ... }).returning()
  )
  
  return project
})
```

### Non-Throwing Variants

For conditional logic instead of throwing errors:

```typescript
import { checkPlanFeature } from '#layers/billing/server/utils/requirePlanFeature'
import { checkPlanLimit } from '#layers/billing/server/utils/requirePlanLimit'
import { checkPermission } from '~/server/utils/requirePermission'

export default defineEventHandler(async (event) => {
  const featureResult = await checkPlanFeature(event, 'api_access')
  const limitResult = await checkPlanLimit(event, 'maxProjects', 5)
  const permResult = await checkPermission(event, { project: ['create'] })
  
  if (!featureResult.allowed) {
    return { error: featureResult.reason, upgrade: true }
  }
  
  // ... continue
})
```

---

---

## Route Middleware (Client-Side)

The auth layer provides two global Nuxt route middlewares that run on every client-side navigation.

### `auth.global.ts` — Authentication Guard

**File:** `layers/auth/app/middleware/auth.global.ts`

Protects all routes, redirecting unauthenticated users to `/signin`. Supports:

- **`auth: false`** — Opt-out entirely (e.g., public pages like invitation acceptance)
- **`auth: { only: 'guest' }`** — Only allow unauthenticated users (signin/signup pages)
- **`publicPages`** — List of paths exempt from auth (configured in `runtimeConfig`)

**When the session check gets no answer (#126, D94):** `useAuth().fetchSession()` keeps what it knew and sets `sessionError` (`rate_limited` for a 429, `unavailable` for anything else) instead of clearing the session. On a page that needs sign-in the middleware tries once more a second later; with still no answer it aborts with a fatal 429 or 503 (the error page's **Try again**), never a redirect to `/signin`. Better-Auth doesn't limit `/get-session` or `/organization/list` at all (`customRules` in `server/utils/auth.ts`): its memory counter only resets after 10 quiet seconds, so steady office use would reach any cap. Sign-in keeps 3 per 10 s. Smoke check: `scripts/session-limit-check.mjs`.

**Dynamic route prefix matching:**

The `isPublicRoute` helper supports both exact and prefix matching so dynamic routes like `/accept-invitation/[uuid]` are correctly exempted when `/accept-invitation` is in `publicPages`:

```typescript
function isPublicRoute(path, localePath, publicPages) {
  return publicPages.some(route => {
    const localized = localePath(route)
    if (path === route || path === localized) return true
    // Prefix match for dynamic child routes (e.g. /accept-invitation/:id)
    if (path.startsWith(route + '/') || path.startsWith(localized + '/')) return true
    return false
  })
}
```

**Adding a new public route:**

```typescript
// server/utils/runtimeConfig.ts
auth: {
  publicPages: [
    '/signin', '/signup', '/pricing',
    '/your-new-public-route'  // Add here
  ]
}
```

---

### `subscription.global.ts` — Subscription Guard

**File:** `layers/auth/app/middleware/subscription.global.ts`

Runs after `auth.global.ts`. Verifies the authenticated user has a valid billing subscription before allowing access. Redirects to `/upgrade` if no valid plan.

**Important:** Respects `auth: false` page meta — routes that opt out of auth also skip the subscription check:

```typescript
export default defineNuxtRouteMiddleware(async (to) => {
  // Skip entirely for pages that don't require auth
  if (to.meta?.auth === false) {
    return
  }
  // Also skip for configured public pages (prefix-matched)
  if (publicPages?.some(p => to.path === p || to.path.startsWith(p + '/'))) {
    return
  }
  // ... subscription validation
})
```

**Why both checks are needed:** `auth.global.ts` and `subscription.global.ts` run independently. Even if `auth.global.ts` skips a route, `subscription.global.ts` must also skip it or it will redirect unauthenticated users to `/signin`.

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Authentication](./01-authentication.md) - Auth utilities
- [Authorization](./01b-authorization.md) - RBAC and RLS
- [Billing](./03-billing.md) - Plan features and limits
- [Admin API](./05-admin-api.md) - Protected routes
- [Invitation System](./14-invitation-system.md) - Public route handling for invitations
