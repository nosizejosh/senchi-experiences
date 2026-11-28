# Authorization

This document covers the authorization system including Row-Level Security (RLS), database access patterns, and role-based access control.

## Table of Contents

- [Overview](#overview)
- [Row-Level Security (RLS)](#row-level-security-rls)
- [Database Clients](#database-clients)
- [RLS Policies](#rls-policies)
- [Usage Patterns](#usage-patterns)
- [Testing RLS](#testing-rls)
- [Key Files](#key-files)
- [Organizations](#organizations)
- [Role-Based Access Control](#role-based-access-control)

---

## Overview

The authorization system provides **defense in depth** through multiple layers:

| Layer | Purpose | Implementation |
|-------|---------|----------------|
| **Application** | Route guards, middleware | Nuxt middleware, API handlers |
| **Database** | Row-Level Security | PostgreSQL RLS policies |
| **Session** | User context | Better Auth sessions + JWT |

**Key Principle:** Even if application-level checks fail, the database enforces access rules.

---

## Row-Level Security (RLS)

### Database Structure

Understanding how the database is organized helps clarify the RLS implementation:

```
PostgreSQL Structure:
├── public (schema)              ← Application tables (Better Auth + your app)
│   ├── user (table)             ← Better Auth user data
│   ├── account (table)          ← Better Auth OAuth accounts
│   ├── session (table)          ← Better Auth sessions
│   ├── verification (table)     ← Better Auth email verification
│   ├── subscription (table)     ← Billing subscriptions
│   ├── file (table)             ← User uploaded files
│   └── audit_log (table)        ← Audit trail
│
├── rls (schema)                 ← RLS helper FUNCTIONS only (no tables!)
│   ├── user_id() (function)     ← Returns current user's ID (text)
│   ├── user_role() (function)   ← Returns current user's role (text)
│   ├── user_email() (function)  ← Returns current user's email (text)
│   ├── org_id() (function)      ← Returns active organization ID (text)
│   ├── jwt() (function)         ← Returns full JWT claims as JSONB
│   ├── is_authenticated()       ← Returns true if user is logged in
│   ├── has_permission(text)     ← Check specific permission
│   ├── is_system_admin()        ← Check system admin status
│   ├── get_user_metadata(text)  ← Extract custom user metadata
│   ├── has_any_role(text[])     ← Check multiple roles
│   └── session_expires_at()     ← Get session expiration timestamp
│
└── drizzle (schema)             ← Drizzle migration tracking
    └── __drizzle_migrations
```

> **Important Distinctions:**
> - The `rls` schema contains **functions only**, not tables
> - Better Auth stores data in `public` schema tables
> - We use `rls` schema to **avoid conflict** with Supabase's protected `auth` schema
> - Functions return `text` to align with Better Auth's JWT string-based claims
> - Database uuid columns are cast to text when comparing: `id::text = rls.user_id()`

### How Helper Functions Work

The `rls.*` functions don't query tables - they read **session variables** set by your application:

```sql
-- This function reads a session variable, NOT a table
CREATE FUNCTION rls.user_id() RETURNS text 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
$$;
```

**Security Features:**
- `SECURITY DEFINER` - Prevents privilege escalation attacks
- `SET search_path` - Prevents search_path injection attacks
- `STABLE` - Allows query planner optimization (executes once per query, not per row)

When `createRLSClient()` runs, it sets these variables before your query:

```typescript
// Inside createRLSClient() - sets session variables
await tx.execute(sql`
  SELECT set_config('request.jwt.claim.sub', ${userId}, true);
  SELECT set_config('request.jwt.claim.role', ${role}, true);
`)
```

Then RLS policies call the functions to get the current user's context:

```sql
-- RLS policy uses rls.user_id() to filter rows (note the ::text cast)
CREATE POLICY "files_select_own" ON "file"
  USING (uploaded_by::text = rls.user_id());
```

### How It Works

```
┌─────────────────────────────────────────────────────────────────┐
│                        Request Flow                              │
├─────────────────────────────────────────────────────────────────┤
│  1. User authenticates via Better Auth                          │
│  2. API handler extracts session from request                   │
│  3. createRLSClient() sets Postgres session variables           │
│  4. RLS policies use rls.user_id() to filter data               │
│  5. Query returns only rows the user is allowed to see          │
└─────────────────────────────────────────────────────────────────┘
```

### Session Variables

The RLS system uses PostgreSQL session variables to pass user context:

| Variable | Helper Function | Purpose |
|----------|-----------------|---------|
| `request.jwt.claim.sub` | `rls.user_id()` | Current user's ID (text) |
| `request.jwt.claim.role` | `rls.user_role()` | User's role (e.g., 'admin') |
| `request.jwt.claim.email` | `rls.user_email()` | User's email |
| `request.jwt.claim.org_id` | `rls.org_id()` | Active organization ID (text) |

### PostgreSQL Roles

| Role | Purpose | RLS Applied? |
|------|---------|--------------|
| `authenticated` | Logged-in users | 
| `anon` | Unauthenticated requests | 
| `postgres` | Superuser (Better Auth, admin) |  Bypasses RLS |
| `authenticated` | Logged-in users | ✅ Yes |
| `anon` | Unauthenticated requests | ✅ Yes |
| `postgres` | Superuser (Better Auth, admin) | ❌ Bypasses RLS |

---

## Database Clients

### RLS-Aware Client (User Operations)

**File:** `server/utils/db-rls.ts`

Use `createRLSClient()` for all user-facing API routes:

```typescript
import { createRLSClient } from '~/server/utils/db-rls'
import * as schema from '~/server/database/schema'

export default defineEventHandler(async (event) => {
  const client = await createRLSClient(event)
  
  // Queries are automatically filtered to current user's data
  const myFiles = await client.rls(tx => 
    tx.select().from(schema.file)
  )
  
  return myFiles
})
```

**API:**

| Property/Method | Type | Description |
|-----------------|------|-------------|
| `isAuthenticated` | `boolean` | Whether user is logged in |
| `context` | `RLSContext \| null` | User ID, role, email, org ID |
| `rls(callback)` | `Promise<T>` | Execute query with RLS applied |
| `admin` | `NodePgDatabase` | Direct DB access (bypasses RLS) |

### Admin Client (System Operations)

**File:** `server/utils/db-admin.ts`

Use `getAdminDB()` for system operations that need full access:

```typescript
import { getAdminDB } from '~/server/utils/db-admin'
import * as schema from '~/server/database/schema'

// For audit logging, webhooks, background jobs
const db = getAdminDB()
const allUsers = await db.select().from(schema.user)
```

⚠️ **Security Warning:** Admin client bypasses all RLS. Use only for:
- Better Auth operations (handled automatically)
- Audit logging
- Webhook handlers
- Background jobs
- Admin panel (after verifying admin role)

### Convenience Functions

```typescript
// Execute single query with RLS
import { withRLS } from '~/server/utils/db-rls'

const files = await withRLS(event, tx => 
  tx.select().from(schema.file)
)

// Require authentication (throws 401 if not logged in)
import { requireRLSClient } from '~/server/utils/db-rls'

const client = await requireRLSClient(event)
// client.context is guaranteed non-null here
```

---

## RLS Policies

### Policy Summary

| Table | SELECT | INSERT | UPDATE | DELETE | Notes |
|-------|--------|--------|--------|--------|-------|
| `user` | own | - | own | - | Better Auth manages create |
| `account` | own | - | - | own | Better Auth manages create/update |
| `verification` | - | - | - | - | Better Auth only |
| `subscription` | own | - | - | - | Billing layer manages |
| `file` | own | own | own | own | Full user control |
| `audit_log` | own | - | - | - | System writes only |

**Legend:** `own` = user's own rows only, `-` = admin connection only

### Policy Definitions

**File:** `supabase/migrations/0002_enable_rls_policies.sql`

Example policy for files:

```sql
-- Users can only see their own files
CREATE POLICY "files_select_own" ON "file"
  FOR SELECT
  TO authenticated
  USING (uploaded_by::text = rls.user_id());

-- Users can only insert files with their own ID
CREATE POLICY "files_insert_own" ON "file"
  FOR INSERT
  TO authenticated
  WITH CHECK (uploaded_by::text = rls.user_id());
```

---

## Usage Patterns

### Pattern 1: User Data Access

```typescript
// server/api/files/index.get.ts
import { createRLSClient } from '~/server/utils/db-rls'
import * as schema from '~/server/database/schema'

export default defineEventHandler(async (event) => {
  const client = await createRLSClient(event)
  
  if (!client.isAuthenticated) {
    throw createError({ statusCode: 401, message: 'Unauthorized' })
  }
  
  // RLS ensures only user's files are returned
  const files = await client.rls(tx => 
    tx.select().from(schema.file)
  )
  
  return files
})
```

### Pattern 2: Protected Insert

```typescript
// server/api/files/upload.post.ts
import { requireRLSClient } from '~/server/utils/db-rls'
import * as schema from '~/server/database/schema'

export default defineEventHandler(async (event) => {
  const client = await requireRLSClient(event)
  const body = await readBody(event)
  
  // RLS policy ensures uploaded_by matches current user
  const [file] = await client.rls(tx => 
    tx.insert(schema.file).values({
      id: uuidv7(),
      name: body.name,
      uploaded_by: client.context.userId  // Must match rls.user_id()
    }).returning()
  )
  
  return file
})
```

### Pattern 3: Admin Override

```typescript
// server/api/admin/users.get.ts
import { requireRLSClient } from '~/server/utils/db-rls'
import { getAdminDB } from '~/server/utils/db-admin'
import * as schema from '~/server/database/schema'

export default defineEventHandler(async (event) => {
  const client = await requireRLSClient(event)
  
  // Verify admin role at application level
  if (client.context.role !== 'admin') {
    throw createError({ statusCode: 403, message: 'Admin required' })
  }
  
  // Use admin client for full access
  const db = getAdminDB()
  const users = await db.select().from(schema.user)
  
  return users
})
```

---

## Testing RLS

### Test Endpoint

**File:** `server/api/test-rls.get.ts`

> ⚠️ **DELETE BEFORE PRODUCTION:** This file is for development testing only.
> Remove it before deploying to production.

A test endpoint is available to verify RLS is working:

```bash
# While logged out
curl http://localhost:3000/api/test-rls
# Expected: isAuthenticated: false, rlsFileCount: 0

# While logged in (via browser)
# Expected: isAuthenticated: true, shows your user context
```

### SQL Console Tests

In Supabase Studio (http://127.0.0.1:54323):

```sql
-- Verify helper functions exist
SELECT rls.user_id();           -- NULL (no context)
SELECT rls.is_authenticated();  -- FALSE

-- Set context and test
SELECT set_config('request.jwt.claim.sub', 'test-uuid', true);
SELECT rls.user_id();           -- 'test-uuid'
SELECT rls.is_authenticated();  -- TRUE

-- View all RLS policies
SELECT tablename, policyname, cmd 
FROM pg_policies 
WHERE schemaname = 'public';

-- List all rls schema functions
\df rls.*
```

---

## Key Files

| File | Purpose |
|------|---------|
| `server/utils/db-rls.ts` | RLS-aware database client |
| `server/utils/db-admin.ts` | Admin database client (bypasses RLS) |
| `supabase/migrations/0001_rls_foundation.sql` | Auth schema, roles, helper functions |
| `supabase/migrations/0002_enable_rls_policies.sql` | RLS policies for all tables |
| `server/utils/auth.ts` | Better Auth config (uses admin DB) |
| `server/api/test-rls.get.ts` | **DEV ONLY** - Delete before production |

---

## Security Considerations

### Defense in Depth

The RLS implementation provides multiple layers of security:

| Layer | Protection | Bypass Condition |
|-------|------------|------------------|
| **Application** | Route guards, middleware | Bug in app code |
| **Database (RLS)** | Row-level filtering | Only via admin connection |
| **Session Variables** | Transaction-scoped | Cannot leak between requests |

### Security Properties

1. **Transaction Isolation** - Session variables set with `set_config(..., true)` are local to the current transaction and automatically cleared

2. **Role Switching** - `SET LOCAL ROLE` is transaction-scoped and auto-resets when transaction ends

3. **No Policies = No Access** - Tables with RLS enabled but no policies (like `jwks`, `verification`) are only accessible via admin connection

4. **USING + WITH CHECK** - Both read and write operations are protected by policies

### Production Checklist

- [ ] Delete `server/api/test-rls.get.ts` before production
- [ ] Audit all uses of `getAdminDB()` - should only be for system operations
- [ ] Review RLS policies match your access requirements
- [ ] Test RLS with multiple user accounts

> **Note:** The `rls_client` user created in `0001_rls_foundation.sql` is not currently used.
> Our implementation uses the main postgres connection with `SET LOCAL ROLE` for role switching.
> The `rls_client` user exists as a placeholder for future dedicated RLS connection pooling.

### Admin Client Warning

```typescript
// ⚠️ getAdminDB() bypasses ALL RLS policies
// Only use for:
// - Better Auth operations (handled automatically)
// - Audit logging
// - Webhook handlers
// - Background jobs
// - Admin panel (after verifying admin role at app level)

const db = getAdminDB() // Full database access!
```

---

## Organizations (In Progress)

Organizations enable multi-tenant access patterns with Better Auth's Organizations plugin.

### Database Tables

| Table | Purpose |
|-------|---------|
| `organization` | Organization/workspace data |
| `member` | Links users to organizations with roles |
| `invitation` | Pending invitations to organizations |
| `session` | Extended with `activeOrganizationId` |

### Organization Roles

| Role | Permissions |
|------|-------------|
| `owner` | Full control, can delete organization |
| `admin` | Manage members and invitations |
| `member` | Read-only access to organization data |

### RLS Policies

```sql
-- Members can view their organizations
CREATE POLICY "org_select_member" ON "organization"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM member 
    WHERE member.organization_id::text = organization.id::text
    AND member.user_id::text = rls.user_id()
  ));

-- Only owners can update/delete organization
CREATE POLICY "org_update_owner" ON "organization"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM member 
    WHERE member.organization_id::text = organization.id::text
    AND member.user_id::text = rls.user_id()
    AND member.role = 'owner'
  ));
```

### Client Usage

```typescript
const { organization } = useAuth()

// Create organization
await organization.create({
  name: 'My Company',
  slug: 'my-company'
})

// List user's organizations
const { data: orgs } = await organization.list()

// Set active organization
await organization.setActive({ organizationId: 'org-id' })

// Invite member
await organization.inviteMember({
  email: 'user@example.com',
  role: 'member'
})
```

### Server Usage with RLS

```typescript
export default defineEventHandler(async (event) => {
  const client = await createRLSClient(event)
  
  // context.orgId contains the active organization ID
  console.log('Active org:', client.context?.orgId)
  
  // Queries are automatically filtered by organization membership
  const orgs = await client.rls(tx => 
    tx.select().from(schema.organization)
  )
  
  return orgs
})
```

---

## Role-Based Access Control ✅ IMPLEMENTED

RBAC provides fine-grained permissions integrated with Better Auth's organization plugin.

### 4-Layer Permission System

The application uses a 4-layer permission system for defense in depth:

```
┌─────────────────────────────────────────────────────────────────┐
│                    PERMISSION CHECK FLOW                         │
├─────────────────────────────────────────────────────────────────┤
│  Layer 1: PLAN FEATURES (requirePlanFeature)                      │
│  Does the org's plan include this feature?                       │
├─────────────────────────────────────────────────────────────────┤
│  Layer 2: PLAN LIMITS (requirePlanLimit)                          │
│  Is the org within its plan limits?                              │
├─────────────────────────────────────────────────────────────────┤
│  Layer 3: RBAC (requirePermission)                                │
│  Does user's role allow this action?                             │
├─────────────────────────────────────────────────────────────────┤
│  Layer 4: RLS (Database)                                          │
│  Can user access this specific data?                             │
└─────────────────────────────────────────────────────────────────┘
```

### Key Files

| File | Purpose |
|------|---------|  
| `server/utils/permissions.ts` | RBAC statements and role definitions |
| `server/utils/requirePermission.ts` | Permission middleware |
| `layers/billing/server/utils/requirePlanFeature.ts` | Plan feature middleware |
| `layers/billing/server/utils/requirePlanLimit.ts` | Plan limit middleware |
| `layers/auth/app/composables/usePermissions.ts` | Client-side permission checks |
| `layers/billing/app/composables/usePlanFeatures.ts` | Client-side plan feature checks |

### Role Definitions

| Role | Description | Key Permissions |
|------|-------------|----------------|
| `owner` | Full control | All permissions, can delete org |
| `admin` | Manage org | All except delete org, billing read-only |
| `member` | Standard user | Create/read/update own resources |
| `viewer` | Read-only | Read access only |

### Server-Side Usage

```typescript
// server/api/projects/create.post.ts
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'
import { requirePermission } from '~/server/utils/requirePermission'

export default defineEventHandler(async (event) => {
  // Layer 1: Check plan feature
  await requirePlanFeature(event, 'api_access')
  
  // Layer 2: Check plan limits
  const currentProjects = await getProjectCount(event)
  await requirePlanLimit(event, 'maxProjects', currentProjects)
  
  // Layer 3: Check RBAC permission
  await requirePermission(event, { project: ['create'] })
  
  // Layer 4: RLS is automatic via createRLSClient()
  const client = await createRLSClient(event)
  // ... create project
})
```

### Client-Side Usage

```typescript
import { usePermissions } from '#layers/auth/app/composables/usePermissions'
import { usePlanFeatures } from '#layers/billing/app/composables/usePlanFeatures'

const { hasPermission, isAdmin, canManageBilling } = usePermissions()
const { hasFeature, withinLimit } = usePlanFeatures()

// Check RBAC permission
if (hasPermission('project', 'delete')) {
  // Show delete button
}

// Check plan feature
if (hasFeature('api_access')) {
  // Show API settings
}
```

### Testing RBAC

See `server/api/example/protected-resource.post.ts` for a complete example.

```bash
# Test as different roles
curl -X POST http://localhost:3000/api/example/protected-resource \
  -H "Cookie: better-auth.session_token=YOUR_SESSION"
```

---

## Related Documentation

- [Authentication](./01-authentication.md) - User identity verification
- [Accounts](./01a-accounts.md) - User account management
- [Database](./02-database.md) - Schema and Drizzle ORM
- [Database Workflow](./11-database-workflow.md) - Migration workflow

---

## External Resources

- [PostgreSQL RLS Documentation](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Drizzle ORM RLS](https://orm.drizzle.team/docs/rls)
- [Better Auth Documentation](https://better-auth.com)
