# Permission System

This document covers the 4-layer permission system for protecting API routes and controlling access to features.

## Table of Contents

- [Overview](#overview)
- [4-Layer Architecture](#4-layer-architecture)
- [Layer 1: Plan Features](#layer-1-plan-features)
- [Layer 2: Plan Limits](#layer-2-plan-limits)
- [Layer 3: RBAC Permissions](#layer-3-rbac-permissions)
- [Layer 4: Row-Level Security](#layer-4-row-level-security)
- [Adding Permission Checks to New Routes](#adding-permission-checks-to-new-routes)
- [Client-Side Permission Checks](#client-side-permission-checks)
- [Testing the Permission System](#testing-the-permission-system)
- [Key Files](#key-files)
- [Testing Guide](#testing-guide)

---

## Overview

The application uses a **4-layer permission system** for defense in depth:

| Layer | Purpose | Middleware | Error Code |
|-------|---------|------------|------------|
| 1. Plan Features | Does plan include feature? | `requirePlanFeature()` | 403 |
| 2. Plan Limits | Is org within limits? | `requirePlanLimit()` | 403 |
| 3. RBAC | Does role allow action? | `requirePermission()` | 403 |
| 4. RLS | Can access this data? | `createRLSClient()` | N/A (filtered) |

**Key Principle:** Even if one layer fails, the others provide protection.

---

## 4-Layer Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    PERMISSION CHECK FLOW                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  User Request                                                    │
│       │                                                          │
│       ▼                                                          │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 1: PLAN FEATURES                                   │    │
│  │ Does the org's plan include this feature?                │    │
│  │ e.g., "Does 'free' plan have 'api_access'?"             │    │
│  │ File: layers/billing/server/utils/requirePlanFeature.ts  │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if yes)                                                 │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 2: PLAN LIMITS                                     │    │
│  │ Is the org within its plan limits?                       │    │
│  │ e.g., "Has org exceeded 3 projects on 'free'?"          │    │
│  │ File: layers/billing/server/utils/requirePlanLimit.ts    │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if within limits)                                       │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 3: ROLE PERMISSIONS (RBAC)                         │    │
│  │ Does user's role allow this action?                      │    │
│  │ e.g., "Can 'member' role delete projects?"              │    │
│  │ File: server/utils/requirePermission.ts                  │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if permitted)                                           │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 4: RLS (Database)                                  │    │
│  │ Can user access this specific data?                      │    │
│  │ e.g., "Is user a member of this organization?"          │    │
│  │ File: server/utils/db-rls.ts                             │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼                                                          │
│  ✅ Access Granted                                               │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## Layer 1: Plan Features

Check if the organization's subscription plan includes a specific feature.

### Usage

```typescript
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'

export default defineEventHandler(async (event) => {
  // Throws 403 if plan doesn't include 'api_access'
  await requirePlanFeature(event, 'api_access')
  
  // ... rest of handler
})
```

### Available Features

Defined in `layers/billing/server/utils/features.ts`:

| Feature Key | Description | Free | Pro |
|-------------|-------------|------|-----|
| `api_access` | REST API access | ❌ | ✅ |
| `priority_support` | Priority support | ❌ | ✅ |
| `custom_domain` | Custom domain | ❌ | ✅ |
| `advanced_analytics` | Advanced analytics | ❌ | ✅ |
| `audit_log` | Audit log access | ❌ | ✅ |
| `sso` | Single Sign-On | ❌ | ✅ |
| `webhooks` | Webhook integrations | ❌ | ✅ |
| `white_label` | White-label branding | ❌ | ✅ |

### Non-Throwing Variant

```typescript
import { checkPlanFeature } from '#layers/billing/server/utils/requirePlanFeature'

const result = await checkPlanFeature(event, 'api_access')
if (!result.allowed) {
  return { error: result.reason, upgrade: true }
}
```

---

## Layer 2: Plan Limits

Check if the organization is within its plan's resource limits.

### Usage

```typescript
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'

export default defineEventHandler(async (event) => {
  const currentProjects = await getProjectCount(event)
  
  // Throws 403 if limit exceeded
  await requirePlanLimit(event, 'maxProjects', currentProjects)
  
  // ... rest of handler
})
```

### Available Limits

| Limit Key | Description | Free | Pro |
|-----------|-------------|------|-----|
| `maxProjects` | Maximum projects | 3 | Unlimited (-1) |
| `maxUsers` | Maximum team members | 1 | Unlimited (-1) |
| `maxStorage` | Storage in MB | 100 | 10,000 |

### Non-Throwing Variant

```typescript
import { checkPlanLimit } from '#layers/billing/server/utils/requirePlanLimit'

const result = await checkPlanLimit(event, 'maxProjects', currentCount)
if (!result.allowed) {
  return { 
    error: result.reason, 
    limit: result.maxAllowed,
    current: result.currentUsage 
  }
}
```

### Get All Limits

```typescript
import { getOrgLimits } from '#layers/billing/server/utils/requirePlanLimit'

const limits = await getOrgLimits(event)
// { maxProjects: { max: 3 }, maxUsers: { max: 1 }, maxStorage: { max: 100 } }
```

---

## Layer 3: RBAC Permissions

Check if the user's role in the organization allows the requested action.

### Usage

```typescript
import { requirePermission } from '~/server/utils/requirePermission'

export default defineEventHandler(async (event) => {
  // Throws 403 if user doesn't have permission
  await requirePermission(event, { project: ['delete'] })
  
  // ... rest of handler
})
```

### Available Resources and Actions

Defined in `server/utils/permissions.ts`:

| Resource | Actions |
|----------|---------|
| `project` | create, read, update, delete, share |
| `file` | create, read, update, delete, share |
| `billing` | read, update |
| `settings` | read, update |
| `auditLog` | read |
| `apiKey` | create, read, delete |
| `team` | invite, remove, updateRole |

### Role Permissions

| Role | Description | Key Permissions |
|------|-------------|-----------------|
| `owner` | Full control | All actions on all resources |
| `admin` | Manage org | All except delete org, billing read-only |
| `member` | Standard user | Create/read/update own resources |
| `viewer` | Read-only | Read access only |

### Non-Throwing Variant

```typescript
import { checkPermission } from '~/server/utils/requirePermission'

const result = await checkPermission(event, { project: ['delete'] })
if (!result.allowed) {
  return { error: result.reason, role: result.role }
}
```

### Check Role Level

```typescript
import { requireRole } from '~/server/utils/requirePermission'

// Throws 403 if user is not at least an admin
await requireRole(event, 'admin')
```

---

## Layer 4: Row-Level Security

RLS is handled automatically at the database level. See [Authorization](./01b-authorization.md) for details.

```typescript
import { createRLSClient } from '~/server/utils/db-rls'

const client = await createRLSClient(event)
const projects = await client.rls(tx => 
  tx.select().from(schema.project)
  // Automatically filtered to user's org
)
```

---

## Adding Permission Checks to New Routes

### Template for Protected Routes

```typescript
// server/api/[resource]/[action].ts
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'
import { requirePermission } from '~/server/utils/requirePermission'
import { createRLSClient } from '~/server/utils/db-rls'

export default defineEventHandler(async (event) => {
  // ============================================
  // LAYER 1: Plan Feature Check (if applicable)
  // ============================================
  // Only add if this endpoint requires a specific plan feature
  // await requirePlanFeature(event, 'api_access')
  
  // ============================================
  // LAYER 2: Plan Limit Check (if applicable)
  // ============================================
  // Only add if this endpoint creates resources that count toward limits
  // const currentCount = await getResourceCount(event)
  // await requirePlanLimit(event, 'maxProjects', currentCount)
  
  // ============================================
  // LAYER 3: RBAC Permission Check
  // ============================================
  // Always add for protected routes
  await requirePermission(event, { 
    resource: ['action'] // e.g., { project: ['create'] }
  })
  
  // ============================================
  // LAYER 4: RLS-Aware Database Access
  // ============================================
  const client = await createRLSClient(event)
  
  // All queries are automatically filtered by org
  const result = await client.rls(tx => 
    tx.select().from(schema.yourTable)
  )
  
  return result
})
```

### Decision Guide

| Scenario | Layer 1 | Layer 2 | Layer 3 | Layer 4 |
|----------|---------|---------|---------|---------|
| Read own data | ❌ | ❌ | ✅ | ✅ |
| Create resource | ❌ | ✅ | ✅ | ✅ |
| Premium feature | ✅ | ❌ | ✅ | ✅ |
| Premium + create | ✅ | ✅ | ✅ | ✅ |
| Admin only | ❌ | ❌ | ✅ (admin role) | ✅ |

### Example: Project Creation

```typescript
// server/api/projects/create.post.ts
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'
import { requirePermission } from '~/server/utils/requirePermission'
import { createRLSClient } from '~/server/utils/db-rls'
import * as schema from '~/server/database/schema'

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  
  // Layer 1: API access is a premium feature
  await requirePlanFeature(event, 'api_access')
  
  // Layer 2: Check project limit
  const client = await createRLSClient(event)
  const [{ count }] = await client.rls(tx => 
    tx.select({ count: sql`count(*)` }).from(schema.project)
  )
  await requirePlanLimit(event, 'maxProjects', Number(count))
  
  // Layer 3: Check RBAC permission
  await requirePermission(event, { project: ['create'] })
  
  // Layer 4: Create with RLS context
  const [project] = await client.rls(tx => 
    tx.insert(schema.project).values({
      name: body.name,
      orgId: client.context?.orgId
    }).returning()
  )
  
  return project
})
```

---

## Client-Side Permission Checks

### Plan Features

```typescript
import { usePlanFeatures } from '#layers/billing/app/composables/usePlanFeatures'

const { hasFeature, withinLimit, planName, isActive } = usePlanFeatures()

// Check feature
if (hasFeature('api_access')) {
  // Show API settings
}

// Check limit
if (withinLimit('maxProjects', currentProjectCount)) {
  // Show create button
}
```

### RBAC Permissions

```typescript
import { usePermissions } from '#layers/auth/app/composables/usePermissions'

const { 
  hasPermission, 
  hasRole, 
  isOwner, 
  isAdmin, 
  canManageBilling 
} = usePermissions()

// Check specific permission
if (hasPermission('project', 'delete')) {
  // Show delete button
}

// Check role level
if (isAdmin.value) {
  // Show admin panel
}
```

### Conditional UI Example

```vue
<template>
  <div>
    <!-- Show based on plan feature -->
    <ApiSettings v-if="hasFeature('api_access')" />
    <UpgradePrompt v-else feature="api_access" />
    
    <!-- Show based on RBAC -->
    <DeleteButton v-if="hasPermission('project', 'delete')" />
    
    <!-- Show based on role -->
    <AdminPanel v-if="isAdmin" />
  </div>
</template>

<script setup lang="ts">
import { usePlanFeatures } from '#layers/billing/app/composables/usePlanFeatures'
import { usePermissions } from '#layers/auth/app/composables/usePermissions'

const { hasFeature } = usePlanFeatures()
const { hasPermission, isAdmin } = usePermissions()
</script>
```

---

## Testing the Permission System

### Manual Testing

#### 1. Test as Unauthenticated User

```bash
curl http://localhost:3000/api/example/protected-resource
# Expected: 401 Unauthorized
```

#### 2. Test Plan Features

```bash
# Login as free plan user
curl -X POST http://localhost:3000/api/example/protected-resource \
  -H "Cookie: better-auth.session_token=FREE_USER_SESSION"
# Expected: 403 (if route requires api_access)
```

#### 3. Test Plan Limits

```sql
-- Create 3 projects for free user (at limit)
INSERT INTO project (id, name, org_id) VALUES 
  (gen_random_uuid(), 'Project 1', 'org-id'),
  (gen_random_uuid(), 'Project 2', 'org-id'),
  (gen_random_uuid(), 'Project 3', 'org-id');
```

```bash
# Try to create 4th project
curl -X POST http://localhost:3000/api/projects/create \
  -H "Cookie: better-auth.session_token=FREE_USER_SESSION" \
  -d '{"name": "Project 4"}'
# Expected: 403 Plan Limit Exceeded
```

#### 4. Test RBAC

```sql
-- Change user role to viewer
UPDATE member SET role = 'viewer' WHERE user_id = 'user-id';
```

```bash
# Try to create project as viewer
curl -X POST http://localhost:3000/api/projects/create \
  -H "Cookie: better-auth.session_token=VIEWER_SESSION" \
  -d '{"name": "New Project"}'
# Expected: 403 Permission denied
```

### Automated Tests

Run the permission tests:

```bash
# Run all permission tests
pnpm test tests/unit/permissions.test.ts
pnpm test tests/unit/require-permission.test.ts
pnpm test tests/unit/require-plan-feature.test.ts
pnpm test tests/unit/require-plan-limit.test.ts

# Run with coverage
pnpm test:coverage
```

### Test Endpoint

A test endpoint is available at `server/api/example/protected-resource.post.ts`:

```bash
curl -X POST http://localhost:3000/api/example/protected-resource \
  -H "Cookie: better-auth.session_token=YOUR_SESSION"
```

> ⚠️ **Delete this file before production deployment.**

---

## Key Files

| File | Purpose |
|------|---------|
| `layers/billing/server/utils/features.ts` | Feature definitions and plan mappings |
| `layers/billing/server/utils/requirePlanFeature.ts` | Plan feature middleware |
| `layers/billing/server/utils/requirePlanLimit.ts` | Plan limit middleware |
| `server/utils/permissions.ts` | RBAC statements and role definitions |
| `server/utils/requirePermission.ts` | RBAC middleware |
| `server/utils/db-rls.ts` | RLS-aware database client |
| `layers/billing/app/composables/usePlanFeatures.ts` | Client-side plan checks |
| `layers/auth/app/composables/usePermissions.ts` | Client-side RBAC checks |
| `server/api/example/protected-resource.post.ts` | Example implementation |

---

## Related Documentation

- [Authorization](./01b-authorization.md) - RLS and database security
- [Billing](./03-billing.md) - Subscription management
- [Middleware](./06-middleware.md) - Request processing chain

---

## External Resources

- [Better Auth Organization Plugin](https://www.better-auth.com/docs/plugins/organization)
- [Better Auth RBAC](https://www.better-auth.com/docs/plugins/organization#custom-permissions)
- [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)

---

## Testing Guide

This section covers how to fully test the 4-layer permission system and the tenant signup flow with plan selection.

**In this section:**
- [Testing the 4-Layer Permission System](#testing-the-4-layer-permission-system)
- [Testing Tenant Signup with Plan Selection](#testing-tenant-signup-with-plan-selection)
- [Manual Testing Checklist](#manual-testing-checklist)
- [Automated Tests](#automated-tests)
- [Troubleshooting](#troubleshooting)

**Prerequisites:**

```bash
# 1. Start the dev server
pnpm dev

# 2. Ensure database is running
# Supabase local or remote should be configured

# 3. Run unit tests
pnpm vitest run tests/unit/permissions.test.ts
pnpm vitest run tests/unit/require-permission.test.ts
pnpm vitest run tests/unit/require-plan-feature.test.ts
pnpm vitest run tests/unit/require-plan-limit.test.ts
```

### Testing the 4-Layer Permission System

The permission system has 4 layers that are checked in order:

```
Layer 1: Plan Features    → Does the plan include this feature?
Layer 2: Plan Limits      → Is the org within its quotas?
Layer 3: RBAC             → Does the user's role allow this action?
Layer 4: RLS              → Can the user access this specific row?
```

#### Layer 1: Plan Features Testing

**What it checks:** Whether the organization's plan includes a specific feature (e.g., `apiAccess`, `prioritySupport`).

**Manual Test Steps:**

1. **Create a Free Plan User:**
   ```
   Navigate to: http://localhost:3000/signup
   Create account with any email
   ```

2. **Test Feature Access:**
   ```bash
   # Call an API that requires a paid feature
   curl -X GET http://localhost:3000/api/example/protected-resource \
     -H "Cookie: <your-session-cookie>"
   ```

3. **Expected Results:**
   - Free plan user → 403 "Feature not available on your plan"
   - Pro plan user → 200 Success

**Code Example:**

```typescript
// In your API route
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'

export default defineEventHandler(async (event) => {
  // This will throw 403 if plan doesn't include 'apiAccess'
  await requirePlanFeature(event, 'apiAccess')
  
  return { message: 'You have API access!' }
})
```

#### Layer 2: Plan Limits Testing

**What it checks:** Whether the organization is within its plan quotas (projects, members, storage).

**Manual Test Steps:**

1. **Check Current Usage:**
   ```
   Navigate to: http://localhost:3000/{tenant_slug}/billing/usage
   ```

2. **Test Limit Enforcement:**
   ```bash
   # Try to create a project when at limit
   curl -X POST http://localhost:3000/api/projects \
     -H "Cookie: <your-session-cookie>" \
     -H "Content-Type: application/json" \
     -d '{"name": "New Project"}'
   ```

3. **Expected Results:**
   - Under limit → 200 Success
   - At/over limit → 403 "Plan limit exceeded"

**Code Example:**

```typescript
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'

export default defineEventHandler(async (event) => {
  // Get current project count for the org
  const currentCount = await getProjectCount(orgId)
  
  // This will throw 403 if at or over limit
  await requirePlanLimit(event, 'maxProjects', currentCount)
  
  // Create the project...
})
```

#### Layer 3: RBAC Testing

**What it checks:** Whether the user's role in the organization allows the action.

**Role Hierarchy:**

```
owner  → Full access to everything
admin  → Can manage team, billing, settings
member → Can create/edit own resources
viewer → Read-only access
```

**Manual Test Steps:**

1. **Invite a User with Different Roles:**
   ```
   Navigate to: http://localhost:3000/{tenant_slug}/settings/team
   Invite user as "viewer"
   ```

2. **Test Permission as Viewer:**
   ```bash
   # Try to create a project as viewer
   curl -X POST http://localhost:3000/api/projects \
     -H "Cookie: <viewer-session-cookie>" \
     -d '{"name": "Test"}'
   ```

3. **Expected Results:**
   - Owner/Admin → 200 Success
   - Member → 200 Success (for own resources)
   - Viewer → 403 "Insufficient permissions"

**Code Example:**

```typescript
import { requirePermission } from '../../utils/requirePermission'

export default defineEventHandler(async (event) => {
  // Check if user can create projects
  await requirePermission(event, 'project', 'create')
  
  // Create the project...
})
```

#### Layer 4: RLS Testing

**What it checks:** Database-level row security ensuring users only see their org's data.

**Manual Test Steps:**

1. **Create Two Organizations:**
   - Org A with User A
   - Org B with User B

2. **Create Data in Each Org:**
   - Create a project in Org A
   - Create a project in Org B

3. **Test Cross-Org Access:**
   ```bash
   # As User A, try to access Org B's project
   curl http://localhost:3000/api/projects/{org-b-project-id} \
     -H "Cookie: <user-a-session>"
   ```

4. **Expected Results:**
   - Own org data → 200 Success
   - Other org data → 404 Not Found (RLS filters it out)

### Testing Tenant Signup with Plan Selection

#### Flow 1: Default Freemium Signup

**URL:** `http://localhost:3000/signup`

**Expected Behavior:**
1. User signs up without plan parameter
2. System assigns `free` plan (or `DEFAULT_SIGNUP_PLAN` env var)
3. User gets free plan limits

**Test Steps:**
```bash
# 1. Navigate to signup page
open http://localhost:3000/signup

# 2. Fill in form and submit
# 3. Check database for subscription
SELECT * FROM subscription WHERE reference_id = '<user-id>';
# Should show plan = 'free'
```

#### Flow 2: Pre-Selected Plan from Marketing Site

**URL:** `http://localhost:3000/signup?plan=pro-monthly`

**Expected Behavior:**
1. User clicks "Get Started" on Pro plan from marketing site
2. Redirected to signup with `?plan=pro-monthly`
3. After signup, user is assigned `pro-monthly` plan
4. User should see Pro features immediately

**Test Steps:**

```bash
# 1. Navigate to signup with plan parameter
open "http://localhost:3000/signup?plan=pro-monthly"

# 2. Fill in the signup form:
#    - Name: Test User
#    - Email: test@example.com
#    - Password: password123
#    - Company Name: Test Company
#    - Company Slug: test-company

# 3. Submit and verify email

# 4. Check database for subscription
SELECT s.plan, s.status, o.name as org_name
FROM subscription s
JOIN organization o ON s.reference_id = o.id
WHERE o.slug = 'test-company';

# Expected: plan = 'pro-monthly', status = 'active'
```

**Valid Plan Values:**
- `free` - Free plan
- `pro-monthly` - Pro Monthly ($29/month)
- `pro-yearly` - Pro Yearly ($290/year)
- `enterprise-monthly` - Enterprise Monthly ($99/month)
- `enterprise-yearly` - Enterprise Yearly ($990/year)

#### Flow 3: Admin Override via Environment Variable

**Environment Variable:** `DEFAULT_SIGNUP_PLAN=pro-monthly`

**Expected Behavior:**
1. Set `DEFAULT_SIGNUP_PLAN` in `.env`
2. All new signups get that plan by default
3. Useful for beta testing or promotions

**Test Steps:**
```bash
# 1. Add to .env
echo "DEFAULT_SIGNUP_PLAN=pro-monthly" >> .env

# 2. Restart dev server
pnpm dev

# 3. Sign up without plan parameter
open http://localhost:3000/signup

# 4. Check database - should have pro-monthly plan
```

#### Verifying Plan Assignment

After signup, verify the plan was assigned correctly:

```sql
-- Check user's subscription
SELECT 
  u.email,
  u.name,
  s.plan,
  s.status,
  s.created_at
FROM "user" u
JOIN subscription s ON s.reference_id = u.id
WHERE u.email = 'test@example.com';

-- Check organization's subscription (if using org-based billing)
SELECT 
  o.name as org_name,
  o.slug,
  s.plan,
  s.status
FROM organization o
JOIN subscription s ON s.reference_id = o.id
WHERE o.slug = 'test-company';
```

#### Testing Plan Features After Signup

```bash
# 1. Login as the new user
# 2. Navigate to billing page
open http://localhost:3000/test-company/billing

# 3. Check the plan displayed matches expected
# 4. Navigate to usage page
open http://localhost:3000/test-company/billing/usage

# 5. Verify limits match the plan
```

### Manual Testing Checklist

#### Permission System Checklist

- [ ] **Plan Features**
  - [ ] Free user cannot access `apiAccess` feature
  - [ ] Pro user can access `apiAccess` feature
  - [ ] Enterprise user can access `prioritySupport` feature

- [ ] **Plan Limits**
  - [ ] Free user limited to 3 projects
  - [ ] Pro user has unlimited projects (-1)
  - [ ] Usage page shows correct current usage
  - [ ] Warning appears when approaching limit (>80%)

- [ ] **RBAC**
  - [ ] Owner can do everything
  - [ ] Admin can manage team and billing
  - [ ] Member can create/edit own resources
  - [ ] Viewer can only read

- [ ] **RLS**
  - [ ] User A cannot see User B's org data
  - [ ] Switching orgs shows correct data
  - [ ] API returns 404 for cross-org access attempts

#### Signup Flow Checklist

- [ ] **Flow 1: Default Signup**
  - [ ] Signup without `?plan` assigns free plan
  - [ ] User sees free plan limits

- [ ] **Flow 2: Pre-Selected Plan**
  - [ ] `?plan=pro-monthly` assigns pro-monthly
  - [ ] `?plan=enterprise-yearly` assigns enterprise-yearly
  - [ ] Invalid plan shows error and blocks signup
  - [ ] User sees correct plan features after signup

- [ ] **Flow 3: Admin Override**
  - [ ] `DEFAULT_SIGNUP_PLAN` env var works
  - [ ] Overrides default free plan

### Automated Tests

#### Running All Permission Tests

```bash
# Run all permission-related tests
pnpm vitest run tests/unit/permissions.test.ts \
  tests/unit/require-permission.test.ts \
  tests/unit/require-plan-feature.test.ts \
  tests/unit/require-plan-limit.test.ts

# Run with verbose output
pnpm vitest run --reporter=verbose tests/unit/
```

#### Test Coverage

| Test File | Coverage |
|-----------|----------|
| `permissions.test.ts` | RBAC statements, role hierarchy, role checks |
| `require-permission.test.ts` | Permission middleware, role requirements |
| `require-plan-feature.test.ts` | Feature checks, subscription status |
| `require-plan-limit.test.ts` | Limit enforcement, usage tracking |

#### Writing New Tests

```typescript
// Example: Testing a new protected route
import { describe, it, expect, vi, beforeEach } from 'vitest'

describe('My Protected Route', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('should require authentication', async () => {
    // Mock no session
    vi.doMock('#layers/billing/../../server/utils/auth', () => ({
      getAuthSession: vi.fn().mockResolvedValue(null)
    }))

    const { myHandler } = await import('./myRoute')
    
    await expect(myHandler({} as any)).rejects.toMatchObject({
      statusCode: 401
    })
  })

  it('should require plan feature', async () => {
    // Mock authenticated but no feature
    vi.doMock('#layers/billing/../../server/utils/auth', () => ({
      getAuthSession: vi.fn().mockResolvedValue({
        user: { id: 'user-123' },
        session: { activeOrganizationId: 'org-456' }
      })
    }))

    vi.doMock('./subscriptionManager', () => ({
      getUserPlanDetails: vi.fn().mockResolvedValue({
        subscription: { plan: 'free', status: 'active' }
      })
    }))

    vi.doMock('./plans', () => ({
      getPlan: vi.fn().mockReturnValue({
        features: { apiAccess: false }
      })
    }))

    const { myHandler } = await import('./myRoute')
    
    await expect(myHandler({} as any)).rejects.toMatchObject({
      statusCode: 403
    })
  })
})
```

### Troubleshooting

**"Unauthorized" (401) on all requests**
- **Cause:** No valid session cookie
- **Fix:** Ensure you're logged in and passing the session cookie

**"Feature not available" (403) when it should be**
- **Cause:** Plan not assigned correctly
- **Fix:** Check `subscription` table for correct plan assignment

**Plan not being assigned on signup**
- **Cause:** `databaseHooks` not running
- **Fix:** Check server logs for `[databaseHooks]` messages

**Usage showing 0 when there's data**
- **Cause:** RLS filtering out data or wrong org context
- **Fix:** Verify `activeOrganizationId` in session

#### Debug Logging

Add these to see what's happening:

```typescript
// In requirePlanFeature.ts
console.log('[requirePlanFeature] Checking feature:', feature)
console.log('[requirePlanFeature] Plan:', planDetails)
console.log('[requirePlanFeature] Has feature:', hasFeature)

// In requirePlanLimit.ts
console.log('[requirePlanLimit] Checking limit:', limitKey)
console.log('[requirePlanLimit] Current:', currentUsage, 'Max:', maxAllowed)

// In requirePermission.ts
console.log('[requirePermission] User role:', userRole)
console.log('[requirePermission] Required:', resource, action)
```

#### Database Queries for Debugging

```sql
-- Check user's active organization
SELECT 
  s.id as session_id,
  s.user_id,
  s.active_organization_id,
  o.name as org_name,
  o.slug
FROM session s
LEFT JOIN organization o ON s.active_organization_id = o.id
WHERE s.user_id = '<user-id>';

-- Check user's org memberships
SELECT 
  m.user_id,
  m.organization_id,
  m.role,
  o.name as org_name
FROM member m
JOIN organization o ON m.organization_id = o.id
WHERE m.user_id = '<user-id>';

-- Check org's subscription
SELECT 
  s.*,
  o.name as org_name
FROM subscription s
JOIN organization o ON s.reference_id = o.id
WHERE o.id = '<org-id>';
```

### Summary

The permission system is tested at multiple levels:

1. **Unit Tests** - Test individual middleware functions in isolation
2. **Integration Tests** - Test the full request flow with mocked auth
3. **Manual Tests** - Verify real user flows in the browser
4. **Database Checks** - Verify data is stored correctly

For the signup flow with plan selection:
- Use `?plan=<plan-name>` URL parameter for pre-selected plans
- Check database after signup to verify plan assignment
- Test all three flows: default, pre-selected, and admin override
