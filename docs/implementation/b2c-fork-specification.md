# B2C Fork Specification

## Executive Summary

This document specifies how to create a **B2C (Business-to-Consumer) fork** of the NuxtLayersStarter that uses **user-based billing** instead of organization-based billing. This fork is designed for applications where individual users subscribe directly, without team/organization features.

---

## Table of Contents

- [Overview](#overview)
- [Key Differences: B2B vs B2C](#key-differences-b2b-vs-b2c)
- [What to Keep](#what-to-keep)
- [What to Remove](#what-to-remove)
- [What to Modify](#what-to-modify)
- [Migration Checklist](#migration-checklist)
- [New Architecture](#new-architecture)
- [Implementation Guide](#implementation-guide)
- [Testing Strategy](#testing-strategy)
- [Maintenance Strategy](#maintenance-strategy)

---

## Overview

### Purpose

Create a streamlined B2C SaaS starter that:
- Bills individual users directly (not organizations)
- Removes team/organization complexity
- Simplifies permission model (no RBAC, just plan features)
- Maintains all core infrastructure (auth, billing providers, RLS)

### Target Use Cases

- Personal productivity apps
- Consumer subscription services
- Individual developer tools
- Content platforms with individual subscriptions
- Any SaaS where users don't need teams

### Estimated Fork Effort

| Phase | Effort |
|-------|--------|
| Initial fork & cleanup | 2-3 days |
| Billing modifications | 2-3 days |
| RLS simplification | 1-2 days |
| UI adjustments | 2-3 days |
| Testing | 2-3 days |
| **Total** | **9-14 days** |

---

## Key Differences: B2B vs B2C

| Aspect | B2B (Current) | B2C (Fork) |
|--------|---------------|------------|
| **Billing Entity** | Organization | User |
| **referenceId** | `organization.id` | `user.id` |
| **Team Features** | Yes (members, roles) | No |
| **RBAC** | Owner/Admin/Member/Viewer | N/A (user owns everything) |
| **Org Switcher** | Yes | No |
| **Invitations** | Yes | No |
| **RLS Context** | User + Org membership | User only |
| **Session** | `activeOrganizationId` | N/A |
| **Limits** | Per organization | Per user |
| **URL Structure** | `/[tenant_slug]/...` | `/dashboard/...` |

---

## What to Keep

### Core Infrastructure (100% Reusable)

| Component | Files | Notes |
|-----------|-------|-------|
| **Better Auth Core** | `server/utils/auth.ts` | Remove org plugin |
| **Database Connection** | `server/utils/db.ts`, `db-rls.ts` | Simplify RLS |
| **Drizzle ORM** | `server/database/schema/*` | Remove org tables |
| **Payment Providers** | `server/utils/polar.ts`, `stripe.ts` | Modify referenceId |
| **Audit Logging** | `server/utils/auditLogger.ts` | Keep as-is |
| **Email (Resend)** | Email utilities | Keep as-is |
| **Webhook Idempotency** | `server/utils/webhookIdempotency.ts` | Keep as-is |

### Layers (Mostly Reusable)

| Layer | Keep | Modify | Remove |
|-------|------|--------|--------|
| `shared` | ✅ All | - | - |
| `auth` | ✅ Most | Signup flow | Org composables |
| `billing` | ✅ Most | referenceId logic | Org-based limits |
| `shell` | ✅ Most | Navigation | Org switcher |
| `dashboard` | ✅ All | - | - |
| `settings` | ✅ Some | - | Team management |

### UI Components (Reusable)

- All Nuxt UI components
- Layout components
- Form components
- Billing UI (with modifications)
- Dashboard widgets

---

## What to Remove

### Database Schema

```typescript
// REMOVE these tables from server/database/schema/

// organization.ts - REMOVE ENTIRE FILE
export const organization = pgTable('organization', ...)
export const member = pgTable('member', ...)
export const invitation = pgTable('invitation', ...)

// auth.ts - REMOVE these columns
session.activeOrganizationId  // Remove
```

### Better Auth Plugins

```typescript
// server/utils/auth.ts - REMOVE organization plugin

// BEFORE (B2B)
plugins: [
  organization({...}),  // REMOVE
  jwt({...}),
  stripe({...}),
]

// AFTER (B2C)
plugins: [
  jwt({...}),
  stripe({...}),
]
```

### Server Utils

| File | Action |
|------|--------|
| `server/utils/requirePermission.ts` | REMOVE (no RBAC) |
| `server/utils/permissions.ts` | REMOVE (no RBAC) |
| `server/database/schema/organization.ts` | REMOVE |

### API Endpoints

| Endpoint | Action |
|----------|--------|
| `/api/org/*` | REMOVE all |
| `/api/permissions/*` | REMOVE all |
| `/api/team/*` | REMOVE all |
| `/api/invitations/*` | REMOVE all |

### Pages

| Page | Action |
|------|--------|
| `/[tenant_slug]/*` | RENAME to `/dashboard/*` |
| `/[tenant_slug]/settings/team` | REMOVE |
| `/[tenant_slug]/settings/members` | REMOVE |

### Composables

| Composable | Action |
|------------|--------|
| `useOrganization.ts` | REMOVE |
| `usePermissions.ts` | REMOVE |
| `useTeam.ts` | REMOVE |

---

## What to Modify

### 1. Subscription Manager

```typescript
// layers/billing/server/utils/subscriptionManager.ts

// BEFORE (B2B)
export async function getUserSubscription(orgId: string) {
  return db.select().from(subscription)
    .where(eq(subscription.referenceId, orgId))
}

// AFTER (B2C)
export async function getUserSubscription(userId: string) {
  return db.select().from(subscription)
    .where(eq(subscription.referenceId, userId))
}
```

### 2. Payment Provider Integration

```typescript
// server/utils/polar.ts

// BEFORE (B2B)
checkout({
  products: [...],
  successUrl: '/{ORGANIZATION_SLUG}/billing',
  // referenceId is org ID
})

// AFTER (B2C)
checkout({
  products: [...],
  successUrl: '/dashboard/billing',
  // referenceId is user ID (automatic from Better Auth)
})
```

```typescript
// server/utils/stripe.ts

// BEFORE (B2B)
authorizeReference: async ({ user, referenceId }) => {
  return authorizeOrgSubscription(user.id, referenceId)
}

// AFTER (B2C)
authorizeReference: async ({ user, referenceId }) => {
  // User can only manage their own subscription
  return referenceId === user.id
}
```

### 3. Plan Feature Middleware

```typescript
// layers/billing/server/utils/requirePlanFeature.ts

// BEFORE (B2B)
export async function requirePlanFeature(event: H3Event, feature: FeatureKey) {
  const session = await getAuthSession(event)
  if (!session?.session?.activeOrganizationId) {
    throw createError({ statusCode: 401 })
  }
  const subscription = await getUserSubscription(session.session.activeOrganizationId)
  // ...
}

// AFTER (B2C)
export async function requirePlanFeature(event: H3Event, feature: FeatureKey) {
  const session = await getAuthSession(event)
  if (!session?.user?.id) {
    throw createError({ statusCode: 401 })
  }
  const subscription = await getUserSubscription(session.user.id)
  // ...
}
```

### 4. Plan Limit Middleware

```typescript
// layers/billing/server/utils/requirePlanLimit.ts

// BEFORE (B2B)
const orgId = session.session.activeOrganizationId
const usage = await getOrgUsage(orgId)

// AFTER (B2C)
const userId = session.user.id
const usage = await getUserUsage(userId)
```

### 5. RLS Policies

```sql
-- BEFORE (B2B) - Filter by org membership
CREATE POLICY "files_select_own" ON "file"
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM member 
      WHERE member.organization_id = file.organization_id 
      AND member.user_id = auth.user_id()
    )
  );

-- AFTER (B2C) - Filter by user ownership
CREATE POLICY "files_select_own" ON "file"
  FOR SELECT TO authenticated
  USING (uploaded_by = auth.user_id());
```

### 6. Signup Flow

```typescript
// server/utils/auth.ts - databaseHooks

// BEFORE (B2B)
databaseHooks: {
  user: {
    create: {
      after: async (user) => {
        // Create organization
        await createOrganization(user)
        // Assign plan to org
        await assignPlanToOrg(orgId, plan)
      }
    }
  }
}

// AFTER (B2C)
databaseHooks: {
  user: {
    create: {
      after: async (user) => {
        // Assign plan directly to user
        await assignPlanToUser(user.id, plan)
      }
    }
  }
}
```

### 7. URL Structure

```typescript
// BEFORE (B2B)
/[tenant_slug]/dashboard
/[tenant_slug]/billing
/[tenant_slug]/settings

// AFTER (B2C)
/dashboard
/billing
/settings
```

### 8. Navigation

```vue
<!-- BEFORE (B2B) - shell/components/AppSidebar.vue -->
<OrgSwitcher />
<NavLink :to="`/${orgSlug}/dashboard`">Dashboard</NavLink>

<!-- AFTER (B2C) -->
<!-- Remove OrgSwitcher -->
<NavLink to="/dashboard">Dashboard</NavLink>
```

---

## Migration Checklist

### Phase 1: Fork & Setup (Day 1)

- [ ] Create new repository from fork
- [ ] Update package.json name and description
- [ ] Update README.md for B2C context
- [ ] Remove organization-related documentation

### Phase 2: Schema Cleanup (Day 2)

- [ ] Remove `organization.ts` schema file
- [ ] Remove `activeOrganizationId` from session table
- [ ] Update `subscription` table (referenceId = userId)
- [ ] Simplify RLS policies to user-only
- [ ] Generate new migrations
- [ ] Test database setup

### Phase 3: Auth Modifications (Day 3)

- [ ] Remove organization plugin from Better Auth
- [ ] Update signup flow (no org creation)
- [ ] Update JWT payload (remove org_id)
- [ ] Remove org-related auth endpoints
- [ ] Test authentication flow

### Phase 4: Billing Modifications (Days 4-5)

- [ ] Update `subscriptionManager.ts` for user-based
- [ ] Update `trialManager.ts` for user-based
- [ ] Update `requirePlanFeature.ts`
- [ ] Update `requirePlanLimit.ts`
- [ ] Update `usageTracker.ts` for user-based
- [ ] Update Polar integration (referenceId = userId)
- [ ] Update Stripe integration (referenceId = userId)
- [ ] Test checkout flow
- [ ] Test webhook handling

### Phase 5: Remove RBAC (Day 6)

- [ ] Remove `permissions.ts`
- [ ] Remove `requirePermission.ts`
- [ ] Remove `usePermissions.ts` composable
- [ ] Update protected routes (remove RBAC checks)
- [ ] Keep only plan feature/limit checks

### Phase 6: UI Cleanup (Days 7-8)

- [ ] Remove org switcher component
- [ ] Update navigation (remove tenant_slug)
- [ ] Rename pages from `[tenant_slug]/*` to direct paths
- [ ] Remove team management pages
- [ ] Remove invitation pages
- [ ] Update billing pages for user context
- [ ] Update settings pages

### Phase 7: Testing (Days 9-10)

- [ ] Update all unit tests
- [ ] Update integration tests
- [ ] Test complete signup → billing flow
- [ ] Test subscription lifecycle
- [ ] Test RLS isolation between users
- [ ] Test plan features and limits

### Phase 8: Documentation (Day 11)

- [ ] Update architecture documentation
- [ ] Update billing documentation
- [ ] Update permission system docs (simplified)
- [ ] Create B2C-specific README
- [ ] Update .env.example

---

## New Architecture

### Simplified Permission Model

```
┌─────────────────────────────────────────────────────────────────┐
│                    B2C PERMISSION CHECK FLOW                     │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  User Request                                                    │
│       │                                                          │
│       ▼                                                          │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 1: AUTHENTICATION                                  │    │
│  │ Is user logged in?                                       │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if authenticated)                                       │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 2: PLAN FEATURES                                   │    │
│  │ Does user's plan include this feature?                   │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if feature included)                                    │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 3: PLAN LIMITS                                     │    │
│  │ Is user within plan quotas?                              │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if within limits)                                       │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 4: RLS (Database)                                  │    │
│  │ User can only access their own data                      │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼                                                          │
│  ✅ Access Granted                                               │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

**Note:** RBAC layer is removed because in B2C, the user is always the "owner" of their own account.

### Simplified Data Model

```
┌──────────────────────────────────────────────────────────────────┐
│                        B2C DATA MODEL                             │
├──────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌─────────────┐         ┌─────────────────┐                     │
│  │    User     │────────▶│  Subscription   │                     │
│  │             │         │                 │                     │
│  │  id         │         │  referenceId    │◀── user.id          │
│  │  email      │         │  plan           │                     │
│  │  name       │         │  status         │                     │
│  └─────────────┘         │  trialEnd       │                     │
│         │                └─────────────────┘                     │
│         │                                                         │
│         ▼                                                         │
│  ┌─────────────┐                                                 │
│  │   Files     │                                                 │
│  │             │                                                 │
│  │  uploadedBy │◀── user.id (RLS filter)                         │
│  └─────────────┘                                                 │
│                                                                   │
│  ┌─────────────┐                                                 │
│  │  Projects   │                                                 │
│  │             │                                                 │
│  │  ownerId    │◀── user.id (RLS filter)                         │
│  └─────────────┘                                                 │
│                                                                   │
└──────────────────────────────────────────────────────────────────┘
```

---

## Implementation Guide

### Step 1: Create Fork

```bash
# Clone the B2B starter
git clone https://github.com/your-org/NuxtLayersStarter.git NuxtLayersStarter-B2C
cd NuxtLayersStarter-B2C

# Create new branch
git checkout -b b2c-conversion

# Update package.json
# Change name to "nuxt-layers-starter-b2c"
```

### Step 2: Remove Organization Schema

```bash
# Delete organization schema
rm server/database/schema/organization.ts

# Update schema index
# Remove: export * from './organization'
```

### Step 3: Update Better Auth Config

```typescript
// server/utils/auth.ts

// Remove organization import
// import { organization } from 'better-auth/plugins'

export const createBetterAuth = () => betterAuth({
  // ... config
  plugins: [
    // REMOVED: organization({...}),
    jwt({...}),
    stripe({...}),
  ],
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          // Assign plan directly to user (no org)
          const plan = getDefaultPlan()
          await assignPlanToUser(user.id, plan)
        }
      }
    }
  }
})
```

### Step 4: Simplify Subscription Manager

```typescript
// layers/billing/server/utils/subscriptionManager.ts

export async function getUserSubscription(userId: string) {
  const db = await useDB()
  const [sub] = await db
    .select()
    .from(subscription)
    .where(eq(subscription.referenceId, userId))
    .limit(1)
  return sub
}

export async function getUserPlanDetails(userId: string) {
  const sub = await getUserSubscription(userId)
  if (!sub) {
    return { subscription: null, plan: getDefaultPlan() }
  }
  return { subscription: sub, plan: getPlan(sub.plan) }
}
```

### Step 5: Update RLS Policies

```sql
-- migrations/XXXX_b2c_rls_policies.sql

-- Drop org-based policies
DROP POLICY IF EXISTS "files_select_org" ON "file";

-- Create user-based policies
CREATE POLICY "files_select_own" ON "file"
  FOR SELECT TO authenticated
  USING (uploaded_by = auth.user_id());

CREATE POLICY "files_insert_own" ON "file"
  FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = auth.user_id());

CREATE POLICY "files_delete_own" ON "file"
  FOR DELETE TO authenticated
  USING (uploaded_by = auth.user_id());
```

### Step 6: Update Page Structure

```bash
# Rename pages
mv layers/dashboard/app/pages/[tenant_slug] layers/dashboard/app/pages/dashboard
mv layers/billing/app/pages/[tenant_slug] layers/billing/app/pages
mv layers/settings/app/pages/[tenant_slug] layers/settings/app/pages

# Update all route references
# Find and replace: /${orgSlug}/ → /
```

---

## Testing Strategy

### Unit Tests to Update

| Test File | Changes |
|-----------|---------|
| `subscription-manager.test.ts` | Use userId instead of orgId |
| `require-plan-feature.test.ts` | Remove org context |
| `require-plan-limit.test.ts` | Remove org context |
| `trial-manager.test.ts` | Use userId |

### Unit Tests to Remove

| Test File | Reason |
|-----------|--------|
| `organization.test.ts` | No orgs in B2C |
| `require-permission.test.ts` | No RBAC in B2C |
| `permissions.test.ts` | No RBAC in B2C |

### Integration Tests

```typescript
describe('B2C Billing Flow', () => {
  it('should assign plan to user on signup', async () => {
    const user = await signUp({ email: 'test@example.com' })
    const sub = await getUserSubscription(user.id)
    expect(sub.referenceId).toBe(user.id)
    expect(sub.plan).toBe('free')
  })

  it('should upgrade user subscription', async () => {
    // Checkout flow with user.id as referenceId
  })

  it('should enforce user-based RLS', async () => {
    // User A cannot see User B's data
  })
})
```

---

## Maintenance Strategy

### Keeping Forks in Sync

1. **Shared Core**: Extract truly shared utilities into a separate package
2. **Cherry-Pick**: Selectively merge bug fixes from B2B to B2C
3. **Feature Flags**: For features that apply to both, use feature flags
4. **Changelog**: Maintain separate changelogs for each fork

### Recommended Sync Schedule

- **Weekly**: Review B2B commits for applicable fixes
- **Monthly**: Sync security updates
- **Quarterly**: Evaluate feature parity needs

### Files That Should Stay in Sync

| Category | Files |
|----------|-------|
| **Auth Core** | `server/utils/auth.ts` (minus org plugin) |
| **Database** | `server/utils/db.ts`, `db-rls.ts` |
| **Payments** | `server/utils/polar.ts`, `stripe.ts` (core logic) |
| **Webhooks** | `server/utils/webhookIdempotency.ts` |
| **UI Components** | Most shared components |

---

## Summary

### B2C Fork Benefits

1. **Simpler Architecture**: No org/team complexity
2. **Faster Development**: Less code to maintain
3. **Cleaner UX**: No org switching, simpler navigation
4. **Focused Use Case**: Optimized for individual users

### B2C Fork Trade-offs

1. **Separate Codebase**: Must maintain two repos
2. **Feature Drift**: May diverge over time
3. **No Team Features**: Can't add teams later without major refactor

### When to Use B2C Fork

- Consumer-facing applications
- Personal productivity tools
- Individual subscription services
- Apps where users don't collaborate

### When to Keep B2B

- Team collaboration tools
- Enterprise software
- Multi-seat licensing
- Any app with team features

---

## References

- [Better Auth Documentation](https://www.better-auth.com/docs)
- [Stripe Billing](https://stripe.com/docs/billing)
- [Polar Documentation](https://docs.polar.sh)
- [Drizzle ORM RLS](https://orm.drizzle.team/docs/rls)
