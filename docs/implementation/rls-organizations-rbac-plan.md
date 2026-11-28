# RLS, Organizations & RBAC Implementation Plan

## Executive Summary

This document outlines a structured approach to implement:
1. **Row-Level Security (RLS)** - Secure all database tables at the Postgres level ✅ **IMPLEMENTED**
2. **Better Auth Organizations** - Multi-tenant organization support ✅ **IMPLEMENTED**
3. **Role-Based Access Control (RBAC)** - Fine-grained permissions system ✅ **IMPLEMENTED**

The implementation ensures Better Auth, Drizzle ORM, and Supabase/PostgreSQL work together seamlessly.

---

## Quick Start: Using RLS in Your Code

### For User-Facing API Routes (RLS Enabled)

```typescript
// server/api/files/index.get.ts
import { createRLSClient } from '~/server/utils/db-rls'
import * as schema from '~/server/database/schema'

export default defineEventHandler(async (event) => {
  const client = await createRLSClient(event)
  
  // This query automatically filters to current user's files only
  const files = await client.rls(tx => 
    tx.select().from(schema.file)
  )
  
  return files
})
```

### For System Operations (Bypass RLS)

```typescript
// server/api/admin/users.get.ts
import { getAdminDB } from '~/server/utils/db-admin'
import * as schema from '~/server/database/schema'

export default defineEventHandler(async (event) => {
  // Verify admin access first!
  await requireAdmin(event)
  
  const db = getAdminDB()
  
  // This query returns ALL users (bypasses RLS)
  const users = await db.select().from(schema.user)
  
  return users
})
```

### Running Migrations

```bash
# Apply RLS foundation (roles, helper functions)
npm run db:migrate

# This runs:
# - 0001_rls_foundation.sql (creates auth schema, roles, functions)
# - 0002_enable_rls_policies.sql (enables RLS on all tables)
# - 0003_superb_loa.sql (adds jwks table for JWT plugin)
```

### Testing RLS

A test endpoint is available at `server/api/test-rls.get.ts`:

```bash
# Unauthenticated - should see 0 rows
curl http://localhost:3000/api/test-rls

# Authenticated - should see only your own data
# (visit in browser while logged in)
```

> ⚠️ **Delete `server/api/test-rls.get.ts` before production deployment.**

---

## Part 1: Row-Level Security (RLS) ✅ COMPLETE

### 1.1 The Challenge

When using Better Auth with Supabase, we face a unique challenge:
- **Supabase uses its own `auth.uid()` function** for RLS policies
- **Better Auth manages its own session/user system** separate from Supabase Auth
- **We need RLS policies that work with Better Auth's user IDs**

### 1.2 Solution Architecture

We'll use the **JWT Plugin approach** from Better Auth combined with **Drizzle's RLS support**:

```
┌─────────────────────────────────────────────────────────────────┐
│                        Request Flow                              │
├─────────────────────────────────────────────────────────────────┤
│  1. User authenticates via Better Auth                          │
│  2. Better Auth issues JWT with user.id in 'sub' claim          │
│  3. Server extracts JWT and sets Postgres session variables     │
│  4. RLS policies use session variables to filter data           │
│  5. Drizzle executes queries with RLS automatically applied     │
└─────────────────────────────────────────────────────────────────┘
```

### 1.3 Implementation Steps

#### Step 1: Add JWT Plugin to Better Auth

```typescript
// server/utils/auth.ts
import { jwt } from 'better-auth/plugins'

export const createBetterAuth = () => betterAuth({
  // ... existing config
  plugins: [
    jwt({
      jwt: {
        expirationTime: '1h',
        // Include organization info in JWT for RLS
        customPayload: async ({ user, session }) => ({
          user_id: user.id,
          email: user.email,
          role: user.role || 'user',
          // Will add org_id after organizations plugin
        })
      }
    }),
    // ... other plugins
  ]
})
```

#### Step 2: Create RLS Helper Functions in Postgres

```sql
-- migrations/0001_rls_foundation.sql

-- Create dedicated RLS schema (avoids conflict with Supabase's auth schema)
CREATE SCHEMA IF NOT EXISTS rls;
GRANT USAGE ON SCHEMA rls TO authenticated, anon;

-- Create a function to get the current user ID from JWT
CREATE OR REPLACE FUNCTION rls.user_id() RETURNS text 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
$$;

-- Create a function to get the current user's role
CREATE OR REPLACE FUNCTION rls.user_role() RETURNS text 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.role', true), '');
$$;

-- Create a function to get the current organization ID
CREATE OR REPLACE FUNCTION rls.org_id() RETURNS text 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.org_id', true), '');
$$;

-- Create custom roles for RLS
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
END $$;

GRANT EXECUTE ON FUNCTION rls.user_id() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.user_role() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.org_id() TO authenticated, anon;
```

#### Step 3: Update Drizzle Schema with RLS Policies

```typescript
// server/database/schema/auth.ts
import { sql } from 'drizzle-orm'
import { pgPolicy, pgTable, uuid, text, timestamp, boolean } from 'drizzle-orm/pg-core'

// Define the authenticated role
const authenticatedRole = pgRole('authenticated').existing()

export const user = pgTable('user', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  // ... other fields
}, (table) => [
  // Users can only read their own data
  pgPolicy('users_select_own', {
    for: 'select',
    to: authenticatedRole,
    using: sql`${table.id}::text = rls.user_id()`,
  }),
  // Users can only update their own data
  pgPolicy('users_update_own', {
    for: 'update',
    to: authenticatedRole,
    using: sql`${table.id}::text = rls.user_id()`,
    withCheck: sql`${table.id}::text = rls.user_id()`,
  }),
])

export const subscription = pgTable('subscription', {
  id: uuid('id').primaryKey(),
  plan: text('plan').notNull(),
  referenceId: text('reference_id').notNull(), // This is the user_id
  // ... other fields
}, (table) => [
  // Users can only see their own subscription
  pgPolicy('subscription_select_own', {
    for: 'select',
    to: authenticatedRole,
    using: sql`${table.referenceId} = rls.user_id()`,
  }),
])

export const file = pgTable('file', {
  id: uuid('id').primaryKey(),
  uploadedBy: uuid('uploaded_by'),
  // ... other fields
}, (table) => [
  // Users can only see their own files
  pgPolicy('files_select_own', {
    for: 'select',
    to: authenticatedRole,
    using: sql`${table.uploadedBy}::text = rls.user_id()`,
  }),
  // Users can only insert files as themselves
  pgPolicy('files_insert_own', {
    for: 'insert',
    to: authenticatedRole,
    withCheck: sql`${table.uploadedBy}::text = rls.user_id()`,
  }),
  // Users can only delete their own files
  pgPolicy('files_delete_own', {
    for: 'delete',
    to: authenticatedRole,
    using: sql`${table.uploadedBy}::text = rls.user_id()`,
  }),
])

export const auditLog = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id'),
  // ... other fields
}, (table) => [
  // Users can only see their own audit logs
  pgPolicy('audit_select_own', {
    for: 'select',
    to: authenticatedRole,
    using: sql`${table.userId}::text = rls.user_id()`,
  }),
  // Only service role can insert audit logs (no user insert)
])
```

#### Step 4: Create RLS-Aware Database Client

```typescript
// server/utils/db-rls.ts
import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { H3Event } from 'h3'
import * as schema from '../database/schema'
import { getDB } from './db'
import { getAuthSession } from './auth'

interface JWTPayload {
  sub: string      // user_id
  role?: string
  org_id?: string
}

/**
 * Creates an RLS-aware database client that sets session variables
 * before executing queries. This ensures RLS policies can access
 * the current user's context.
 */
export async function createRLSClient(event: H3Event) {
  const db = getDB()
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    // Return client with anon role for unauthenticated requests
    return {
      db,
      rls: async <T>(callback: (tx: typeof db) => Promise<T>): Promise<T> => {
        return await db.transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL ROLE anon;`)
          return await callback(tx as typeof db)
        })
      }
    }
  }

  const token: JWTPayload = {
    sub: session.user.id,
    role: session.user.role || 'user',
    // org_id will be added after organizations plugin
  }

  return {
    db,
    /**
     * Execute queries with RLS context set
     * All queries within the callback will have RLS policies applied
     */
    rls: async <T>(callback: (tx: typeof db) => Promise<T>): Promise<T> => {
      return await db.transaction(async (tx) => {
        // Set JWT claims for RLS policies
        await tx.execute(sql`
          SELECT set_config('request.jwt.claim.sub', ${token.sub}, true);
          SELECT set_config('request.jwt.claim.role', ${token.role || 'user'}, true);
          SET LOCAL ROLE authenticated;
        `)
        
        try {
          return await callback(tx as typeof db)
        } finally {
          // Reset role after transaction
          await tx.execute(sql`RESET ROLE;`)
        }
      })
    },
    /**
     * Execute queries as admin (bypasses RLS)
     * Use sparingly - only for system operations
     */
    admin: db
  }
}

// Usage example:
// const client = await createRLSClient(event)
// const files = await client.rls(tx => tx.select().from(schema.file))
```

#### Step 5: Service Role for Better Auth Operations

Better Auth needs to bypass RLS for its internal operations:

```typescript
// server/utils/db-admin.ts
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import * as schema from '../database/schema'
import { getPgPool } from './drivers'

/**
 * Admin database client that bypasses RLS
 * Used by Better Auth and system operations
 */
export const getAdminDB = () => {
  const db = drizzle({ client: getPgPool(), schema })
  
  return {
    /**
     * Execute queries bypassing RLS (as postgres/service role)
     */
    query: async <T>(callback: (db: typeof db) => Promise<T>): Promise<T> => {
      // The default connection already has superuser privileges
      // No need to set role explicitly
      return await callback(db)
    }
  }
}
```

---

## Part 2: Better Auth Organizations ✅ COMPLETE

### 2.1 Overview

The Organizations plugin provides:
- Multi-tenant organization support
- Member management with roles
- Invitation system
- Team support (optional)

### 2.2 Implementation Steps

#### Step 1: Add Organization Plugin

```typescript
// server/utils/auth.ts
import { organization } from 'better-auth/plugins'

export const createBetterAuth = () => betterAuth({
  // ... existing config
  plugins: [
    organization({
      // Allow users to create organizations
      allowUserToCreateOrganization: true,
      // Organization creation callback
      organizationCreation: {
        afterCreate: async ({ organization, user }) => {
          // Assign default plan to organization
          // Log audit event
        }
      }
    }),
    // ... other plugins
  ]
})
```

#### Step 2: Add Organization Schema to Drizzle

```typescript
// server/database/schema/organization.ts
import { sql } from 'drizzle-orm'
import { pgPolicy, pgTable, uuid, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth'

const authenticatedRole = pgRole('authenticated').existing()

export const organization = pgTable('organization', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').unique(),
  logo: text('logo'),
  metadata: text('metadata'), // JSON string for additional data
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  // Members can view their organizations
  pgPolicy('org_select_member', {
    for: 'select',
    to: authenticatedRole,
    using: sql`
      EXISTS (
        SELECT 1 FROM member 
        WHERE member.organization_id::text = ${table.id}::text
        AND member.user_id::text = rls.user_id()
      )
    `,
  }),
  // Only owners can update organization
  pgPolicy('org_update_owner', {
    for: 'update',
    to: authenticatedRole,
    using: sql`
      EXISTS (
        SELECT 1 FROM member 
        WHERE member.organization_id::text = ${table.id}::text
        AND member.user_id::text = rls.user_id()
        AND member.role = 'owner'
      )
    `,
  }),
])

export const member = pgTable('member', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id').notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  role: text('role').notNull().default('member'), // owner, admin, member
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  // Members can see other members in their org
  pgPolicy('member_select_same_org', {
    for: 'select',
    to: authenticatedRole,
    using: sql`
      EXISTS (
        SELECT 1 FROM member m2 
        WHERE m2.organization_id::text = ${table.organizationId}::text
        AND m2.user_id::text = rls.user_id()
      )
    `,
  }),
])

export const invitation = pgTable('invitation', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id').notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role').notNull().default('member'),
  status: text('status').notNull().default('pending'), // pending, accepted, rejected, expired
  inviterId: uuid('inviter_id').notNull()
    .references(() => user.id),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  // Admins/owners can see invitations for their org
  pgPolicy('invitation_select_admin', {
    for: 'select',
    to: authenticatedRole,
    using: sql`
      EXISTS (
        SELECT 1 FROM member 
        WHERE member.organization_id::text = ${table.organizationId}::text
        AND member.user_id::text = rls.user_id()
        AND member.role IN ('owner', 'admin')
      )
    `,
  }),
])
```

#### Step 3: Add Client Plugin

```typescript
// layers/auth/app/utils/auth-client.ts
import { createAuthClient } from 'better-auth/vue'
import { organizationClient } from 'better-auth/client/plugins'

export const authClient = createAuthClient({
  plugins: [
    organizationClient()
  ]
})
```

#### Step 4: Update Session to Include Active Organization

```typescript
// server/database/schema/session.ts (update existing)
export const session = pgTable('session', {
  // ... existing fields
  activeOrganizationId: uuid('active_organization_id')
    .references(() => organization.id),
})
```

---

## Part 3: Role-Based Access Control (RBAC) ✅ COMPLETE

### 3.1 Access Control Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    RBAC Architecture                             │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐         │
│  │   Roles     │───▶│ Permissions │───▶│  Resources  │         │
│  └─────────────┘    └─────────────┘    └─────────────┘         │
│                                                                  │
│  Built-in Roles:                                                │
│  • owner   - Full control, can delete org                       │
│  • admin   - Full control except delete org/change owner        │
│  • member  - Read-only, limited actions                         │
│                                                                  │
│  Custom Roles (optional):                                       │
│  • editor  - Can create/edit content                            │
│  • viewer  - Read-only access                                   │
│  • billing - Can manage billing only                            │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### 3.2 Implementation Steps

#### Step 1: Define Access Control Statements

```typescript
// server/utils/permissions.ts
import { createAccessControl } from 'better-auth/plugins/access'
import { 
  defaultStatements, 
  adminAc, 
  memberAc, 
  ownerAc 
} from 'better-auth/plugins/organization/access'

/**
 * Define all resources and their possible actions
 */
const statement = {
  ...defaultStatements,
  // Organization resources (from default)
  // organization: ['update', 'delete']
  // member: ['create', 'update', 'delete']
  // invitation: ['create', 'cancel']
  
  // Custom resources for our app
  project: ['create', 'read', 'update', 'delete', 'share'],
  file: ['create', 'read', 'update', 'delete', 'share'],
  billing: ['read', 'update'],
  settings: ['read', 'update'],
  auditLog: ['read'],
} as const

export const ac = createAccessControl(statement)

/**
 * Define roles with their permissions
 */
export const owner = ac.newRole({
  ...ownerAc.statements,
  project: ['create', 'read', 'update', 'delete', 'share'],
  file: ['create', 'read', 'update', 'delete', 'share'],
  billing: ['read', 'update'],
  settings: ['read', 'update'],
  auditLog: ['read'],
})

export const admin = ac.newRole({
  ...adminAc.statements,
  project: ['create', 'read', 'update', 'delete', 'share'],
  file: ['create', 'read', 'update', 'delete', 'share'],
  billing: ['read', 'update'],
  settings: ['read', 'update'],
  auditLog: ['read'],
})

export const member = ac.newRole({
  ...memberAc.statements,
  project: ['create', 'read', 'update'],
  file: ['create', 'read', 'update'],
  billing: ['read'],
  settings: ['read'],
})

export const viewer = ac.newRole({
  project: ['read'],
  file: ['read'],
  billing: ['read'],
  settings: ['read'],
})

export const roles = { owner, admin, member, viewer }
```

#### Step 2: Configure Organization Plugin with RBAC

```typescript
// server/utils/auth.ts
import { organization } from 'better-auth/plugins'
import { ac, roles } from './permissions'

export const createBetterAuth = () => betterAuth({
  plugins: [
    organization({
      ac,
      roles,
      // Enable dynamic roles (stored in DB)
      dynamicRoles: {
        enabled: true,
        // Custom roles can be created per-organization
      }
    }),
  ]
})
```

#### Step 3: Add Client-Side RBAC

```typescript
// layers/auth/app/utils/auth-client.ts
import { organizationClient } from 'better-auth/client/plugins'
import { ac, roles } from '~/server/utils/permissions'

export const authClient = createAuthClient({
  plugins: [
    organizationClient({
      ac,
      roles
    })
  ]
})
```

#### Step 4: Create Permission Middleware

```typescript
// server/utils/requirePermission.ts
import type { H3Event } from 'h3'
import { getAuthSession, useServerAuth } from './auth'

type Resource = 'project' | 'file' | 'billing' | 'settings' | 'auditLog' | 'organization' | 'member' | 'invitation'
type Action = 'create' | 'read' | 'update' | 'delete' | 'share' | 'cancel'

/**
 * Middleware to check if user has permission for an action
 */
export async function requirePermission(
  event: H3Event,
  permissions: Partial<Record<Resource, Action[]>>
) {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }

  const auth = useServerAuth()
  
  const hasPermission = await auth.api.hasPermission({
    headers: event.headers,
    body: { permissions }
  })

  if (!hasPermission) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'You do not have permission to perform this action'
    })
  }

  return session
}

// Usage in API routes:
// await requirePermission(event, { project: ['create'] })
```

#### Step 5: Vue Composable for Permissions

```typescript
// layers/auth/app/composables/usePermissions.ts
import { computed } from 'vue'
import { authClient } from '../utils/auth-client'

export function usePermissions() {
  const { data: session } = authClient.useSession()
  
  /**
   * Check if current user has permission (async, checks server)
   */
  const hasPermission = async (permissions: Record<string, string[]>) => {
    const result = await authClient.organization.hasPermission({
      permissions
    })
    return result.data?.hasPermission ?? false
  }

  /**
   * Check role permission (sync, client-side only)
   * Does not include dynamic roles
   */
  const checkRolePermission = (
    permissions: Record<string, string[]>,
    role?: string
  ) => {
    const userRole = role || session.value?.user?.role || 'member'
    return authClient.organization.checkRolePermission({
      permissions,
      role: userRole
    })
  }

  /**
   * Common permission checks
   */
  const can = {
    createProject: () => checkRolePermission({ project: ['create'] }),
    editProject: () => checkRolePermission({ project: ['update'] }),
    deleteProject: () => checkRolePermission({ project: ['delete'] }),
    manageBilling: () => checkRolePermission({ billing: ['update'] }),
    manageMembers: () => checkRolePermission({ member: ['create', 'update', 'delete'] }),
    viewAuditLog: () => checkRolePermission({ auditLog: ['read'] }),
  }

  return {
    hasPermission,
    checkRolePermission,
    can
  }
}
```

---

## Part 4: Integration & Migration Plan

### 4.1 Migration Order

```
Phase 1: Foundation (Week 1)
├── 1.1 Add JWT plugin to Better Auth
├── 1.2 Create RLS helper functions in Postgres
├── 1.3 Create RLS-aware database client
└── 1.4 Test RLS with existing tables

Phase 2: Organizations (Week 2)
├── 2.1 Add Organization plugin
├── 2.2 Create organization schema with RLS
├── 2.3 Update session schema
├── 2.4 Add client-side organization support
└── 2.5 Create organization management UI

Phase 3: RBAC (Week 3)
├── 3.1 Define access control statements
├── 3.2 Configure roles and permissions
├── 3.3 Add permission middleware
├── 3.4 Create Vue composables
└── 3.5 Update UI with permission checks

Phase 4: Testing & Documentation (Week 4)
├── 4.1 Write RLS policy tests
├── 4.2 Write permission tests
├── 4.3 Integration testing
└── 4.4 Update documentation
```

### 4.2 Database Migrations

```sql
-- Migration 1: RLS Foundation
-- migrations/0001_rls_foundation.sql

-- Create dedicated RLS schema (avoids conflict with Supabase's auth schema)
CREATE SCHEMA IF NOT EXISTS rls;
GRANT USAGE ON SCHEMA rls TO authenticated, anon;

-- Create helper functions with SECURITY DEFINER
CREATE OR REPLACE FUNCTION rls.user_id() RETURNS text 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.user_role() RETURNS text 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.role', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.org_id() RETURNS text 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.org_id', true), '');
$$;

-- Create roles
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
END $$;

-- Grant permissions
GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.user_id() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.user_role() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.org_id() TO authenticated, anon;
```

```sql
-- Migration 2: Enable RLS on existing tables
-- migrations/0002_enable_rls.sql

-- Enable RLS on user table
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_select_own" ON "user"
  FOR SELECT TO authenticated
  USING (id::text = rls.user_id());

CREATE POLICY "users_update_own" ON "user"
  FOR UPDATE TO authenticated
  USING (id::text = rls.user_id())
  WITH CHECK (id::text = rls.user_id());

-- Enable RLS on subscription table
ALTER TABLE "subscription" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "subscription_select_own" ON "subscription"
  FOR SELECT TO authenticated
  USING (reference_id = rls.user_id());

-- Enable RLS on file table
ALTER TABLE "file" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "files_select_own" ON "file"
  FOR SELECT TO authenticated
  USING (uploaded_by::text = rls.user_id());

CREATE POLICY "files_insert_own" ON "file"
  FOR INSERT TO authenticated
  WITH CHECK (uploaded_by::text = rls.user_id());

CREATE POLICY "files_delete_own" ON "file"
  FOR DELETE TO authenticated
  USING (uploaded_by::text = rls.user_id());

-- Enable RLS on audit_log table
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "audit_select_own" ON "audit_log"
  FOR SELECT TO authenticated
  USING (user_id::text = rls.user_id());
```

### 4.3 Testing Strategy

```typescript
// tests/integration/rls.test.ts
describe('Row-Level Security', () => {
  describe('User table', () => {
    it('should only return own user data', async () => {
      // Create two users
      // User A should not see User B's data
    })
    
    it('should prevent updating other users', async () => {
      // User A should not be able to update User B
    })
  })

  describe('File table', () => {
    it('should only return own files', async () => {})
    it('should prevent deleting other users files', async () => {})
  })

  describe('Organization context', () => {
    it('should return org data for members', async () => {})
    it('should hide org data from non-members', async () => {})
  })
})
```

---

## Part 5: Security Considerations

### 5.1 Service Role Access

Better Auth needs to bypass RLS for internal operations:

```typescript
// Ensure Better Auth uses admin connection
export const createBetterAuth = () => betterAuth({
  database: drizzleAdapter(
    getAdminDB(), // Uses service role, bypasses RLS
    { provider: 'pg', schema }
  ),
  // ...
})
```

### 5.2 API Route Protection

```typescript
// All API routes should use RLS client
export default defineEventHandler(async (event) => {
  const client = await createRLSClient(event)
  
  // This query will have RLS applied
  const files = await client.rls(tx => 
    tx.select().from(schema.file)
  )
  
  return files
})
```

### 5.3 Audit Logging

```typescript
// Audit logs should be inserted with admin client
export async function logAuditEvent(data: AuditLogData) {
  const adminDb = getAdminDB()
  await adminDb.query(db => 
    db.insert(schema.auditLog).values(data)
  )
}
```

---

## Part 6: File Structure

```
server/
├── database/
│   └── schema/
│       ├── auth.ts           # Updated with RLS policies
│       ├── organization.ts   # New: org, member, invitation tables
│       ├── file.ts           # Updated with RLS policies
│       └── auditLog.ts       # Updated with RLS policies
├── utils/
│   ├── auth.ts               # Updated with JWT + Organization plugins
│   ├── db.ts                 # Existing
│   ├── db-rls.ts             # New: RLS-aware client
│   ├── db-admin.ts           # New: Admin client (bypasses RLS)
│   ├── permissions.ts        # New: RBAC definitions
│   └── requirePermission.ts  # New: Permission middleware

layers/auth/
└── app/
    ├── composables/
    │   └── usePermissions.ts # New: Permission composable
    └── utils/
        └── auth-client.ts    # Updated with organization client

migrations/
├── 0001_rls_foundation.sql
├── 0002_enable_rls.sql
└── 0003_organizations.sql
```

---

## References

- [Drizzle ORM RLS Documentation](https://orm.drizzle.team/docs/rls)
- [Better Auth JWT Plugin](https://www.better-auth.com/docs/plugins/jwt)
- [Better Auth Organization Plugin](https://www.better-auth.com/docs/plugins/organization)
- [Supabase RLS Guide](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Drizzle SupaSecureSlack Example](https://github.com/rphlmr/drizzle-supabase-rls)
