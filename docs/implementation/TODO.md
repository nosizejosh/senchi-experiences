# Implementation TODO - Consolidated Task List

> **Last Updated**: 2026-01-09
> **Source Documents**: 
> - `rls-organizations-rbac-plan.md`
> - `billing-tenant-permissions-architecture.md`

This document consolidates all outstanding implementation tasks from both architecture documents into a single, prioritized checklist.

---

## Status Legend
- ✅ **DONE** - Implemented and tested
- 🔄 **IN PROGRESS** - Currently being worked on
- ⏳ **PENDING** - Not started
- 🔗 **BLOCKED** - Waiting on dependency

---

## Phase 1: Foundation (RLS & Organizations) ✅ COMPLETE

### 1.1 Row-Level Security (RLS) ✅
- [x] Create RLS helper functions in Postgres (`auth.user_id()`, `auth.org_id()`)
- [x] Create `authenticated` and `anon` roles
- [x] Add RLS policies to schema via Drizzle
- [x] Create `createRLSClient()` for RLS-aware queries
- [x] Create `getAdminDB()` for system operations (bypass RLS)
- [x] Add JWT plugin to Better Auth for RLS context
- [x] Test RLS with `test-rls.get.ts` endpoint

### 1.2 Better Auth Organizations ✅
- [x] Add Organization plugin to Better Auth
- [x] Create organization schema (organization, member, invitation tables)
- [x] Add `activeOrganizationId` to session table
- [x] Add organization client plugin
- [x] Implement org creation on user signup
- [x] Implement org switching

---

## Phase 2: Billing Infrastructure ✅ MOSTLY COMPLETE

### 2.1 Plan Definitions ✅
- [x] Define `PLANS` constant with all tiers (free, pro-monthly, pro-yearly)
- [x] Define `PlanFeatures` interface with limits
- [x] Create `getPlan()`, `getAllPlans()`, `getPlanByProductId()` utilities
- [x] Environment variables for Polar/Stripe product IDs

### 2.2 Subscription Management ✅
- [x] Use Better Auth's built-in `subscription` table with `referenceId` for org billing
- [x] Create `syncSubscriptionFromProvider()` for webhook handling
- [x] Create `getUserSubscription()` / `getUserPlanDetails()` utilities
- [x] Create `assignPlanToUser()` for initial plan assignment

### 2.3 Payment Provider Integration ✅
- [x] Polar SDK integration with Better Auth plugin
- [x] Polar checkout flow with `referenceId` (org-based)
- [x] Polar webhook handlers:
  - [x] `subscription.created` / `subscription.updated`
  - [x] `order.paid` (one-time purchases)
- [x] Stripe plugin configuration (basic setup)
- [ ] ⏳ Stripe checkout flow testing
- [ ] ⏳ Stripe webhook handlers testing

### 2.4 Billing UI ✅
- [x] Upgrade page (`/upgrade`) with plan selection
- [x] Billing settings page (`/[tenant_slug]/billing`) with:
  - [x] Overview tab (current plan, features, status)
  - [x] Invoices tab (payment history)
  - [x] Usage tab (resource usage bars)
- [x] Polar customer portal redirect
- [x] Orders API with dual-mode (org-based vs user-based)

---

## Phase 3: Permission System ✅ COMPLETE

### 3.1 Plan Feature Gating ✅
> **Source**: billing-tenant-permissions-architecture.md (Layer 1)

- [x] Create `requirePlanFeature()` server middleware
  ```typescript
  // Check if org's plan includes a feature
  await requirePlanFeature(event, 'api_access')
  ```
- [x] Create `FEATURES` constant with feature definitions (`layers/billing/server/utils/features.ts`)
- [x] Create `PLAN_FEATURES` mapping for each plan
- [x] Create `usePlanFeatures()` composable for client-side checks (already existed)

### 3.2 Plan Limits Enforcement ✅
> **Source**: billing-tenant-permissions-architecture.md (Layer 2)

- [x] Create `requirePlanLimit()` server middleware
  ```typescript
  // Check if org is within plan limits
  await requirePlanLimit(event, 'maxProjects', currentProjectCount)
  ```
- [x] Create `getOrgLimits()` utility
- [x] Create `/api/billing/limits` endpoint
- [x] Implement actual usage tracking (`layers/billing/server/utils/usageTracker.ts`):
  - [x] Project count per org
  - [x] Team member count per org
  - [x] Storage usage per org
- [x] Update Usage tab to show real data (`layers/billing/app/pages/[tenant_slug]/billing/usage.vue`)
- [x] Add limit warnings in UI when approaching limits (>80%)
- [x] Create `/api/billing/usage` endpoint

### 3.3 RBAC (Role-Based Access Control) ✅
> **Source**: rls-organizations-rbac-plan.md (Part 3)

- [x] Define access control statements for resources (`server/utils/permissions.ts`):
  ```typescript
  const statement = {
    ...defaultStatements,
    project: ['create', 'read', 'update', 'delete', 'share'],
    file: ['create', 'read', 'update', 'delete', 'share'],
    billing: ['read', 'update'],
    settings: ['read', 'update'],
    auditLog: ['read'],
    apiKey: ['create', 'read', 'delete'],
    team: ['invite', 'remove', 'updateRole']
  }
  ```
- [x] Define role permissions (owner, admin, member, viewer)
- [x] Configure Organization plugin with RBAC (`ac`, `roles`)
- [x] Create `requirePermission()` server middleware (`server/utils/requirePermission.ts`)
- [x] Create `usePermissions()` composable for client-side checks (`layers/auth/app/composables/usePermissions.ts`)
- [x] Create `/api/permissions/check` and `/api/permissions/role` endpoints
- [ ] ⏳ Add permission checks to all protected routes
- [x] Create comprehensive permission system documentation (`docs/code/12-permission-system.md`)
- [x] Create unit tests for permission system (`tests/unit/permissions.test.ts`, `require-permission.test.ts`, etc.)

### 3.4 Combined Permission Check ✅
> **Source**: billing-tenant-permissions-architecture.md (4-layer flow)

- [x] Example implementation in `server/api/example/protected-resource.post.ts`:
  1. Plan Features (`requirePlanFeature`) ✅
  2. Plan Limits (`requirePlanLimit`) ✅
  3. RBAC (`requirePermission`) ✅
  4. RLS (handled at database level) ✅

---

## Phase 4: Trial & Subscription Lifecycle ✅

### 4.1 Trial Management
- [x] Implement trial period tracking (`trialManager.ts`)
- [x] Trial countdown banner component (`TrialBanner.vue`)
- [x] Trial expiration handling (downgrade to free)
- [x] Grace period for failed payments (7 days)
- [x] Trial status API endpoint (`/api/billing/trial-status`)
- [x] Client composable (`useTrialStatus.ts`)
- [ ] Email notifications for trial ending (Phase 5)

### 4.2 Subscription Status Handling
- [x] Handle `past_due` status (grace period)
- [x] Handle `canceled` status (access until period end)
- [x] Implement downgrade flow (reduce limits gracefully)
- [x] Implement upgrade flow (immediate access to new features)
- [x] Payment failure/success handlers (`subscriptionLifecycle.ts`)

### 4.3 Webhook Idempotency
- [x] Create `processed_webhook` table (`webhook.ts` schema)
- [x] Check for duplicate webhook events
- [x] Log all webhook events for debugging
- [x] Idempotent webhook processor (`webhookIdempotency.ts`)

---

## Phase 5: UI Polish & UX ⏳

### 5.1 Pricing Page ✅
- [x] Create public pricing page with plan comparison (`app/pages/pricing.vue`)
- [x] Feature comparison table (using `UPricingTable`)
- [x] FAQ section (using `UAccordion`)
- [x] CTA buttons linking to signup with plan (`?plan=pro-monthly`, etc.)

### 5.2 Dashboard Enhancements ✅
- [x] Add usage indicators (projects, storage, members) - `HomeUsage.vue`
- [x] Add "Upgrade" prompts when approaching limits
- [x] Add trial countdown banner (if trialing)
- [x] Add past-due warning banner

### 5.3 Settings Enhancements ✅
- [x] Team management page (invite, remove, change roles) - `members.vue`, `/api/org/members`, `/api/org/invite`
- [x] Organization settings (name, slug, logo) - `organization.vue`, `/api/org/current`, `/api/org/update`
- [x] Danger zone (delete org, transfer ownership) - `/api/org/delete`, `/api/org/transfer`

---

## Phase 6: Testing & Security ⏳

### 6.1 Security Hardening
- [ ] Verify webhook signature validation (Stripe & Polar)
- [ ] Audit all API routes for proper auth checks
- [ ] Verify RLS policies are enforced
- [ ] Test cross-org data isolation
- [ ] Remove `test-rls.get.ts` before production

### 6.2 Integration Tests
- [ ] Test complete signup → checkout → dashboard flow
- [ ] Test upgrade/downgrade flows
- [ ] Test trial expiration
- [ ] Test webhook handling (mock events)
- [ ] Test permission checks at all layers

### 6.3 Load Testing
- [ ] Test RLS performance under load
- [ ] Test subscription check performance
- [ ] Optimize hot paths (caching?)

---

## Quick Reference: Key Files

### Server Utils
| File | Purpose |
|------|---------|
| `server/utils/auth.ts` | Better Auth configuration |
| `server/utils/db-rls.ts` | RLS-aware database client |
| `server/utils/polar.ts` | Polar payment provider |
| `server/utils/stripe.ts` | Stripe payment provider |
| `layers/billing/server/utils/plans.ts` | Plan definitions |
| `layers/billing/server/utils/subscriptionManager.ts` | Subscription utilities |

### API Endpoints
| Endpoint | Purpose |
|----------|---------|
| `/api/billing/plan` | Get org's plan details |
| `/api/billing/status` | Check subscription validity |
| `/api/billing/orders` | Get payment history |
| `/api/auth/customer/portal` | Polar customer portal |

### Pages
| Page | Purpose |
|------|---------|
| `/upgrade` | Plan selection & checkout |
| `/[tenant_slug]/billing` | Billing management |
| `/[tenant_slug]/settings` | Org settings |

---

## Architecture Decisions

### Why org-based billing (not user-based)?
- One subscription per organization simplifies billing
- Team members inherit access from org's plan
- Easier to manage limits (per-org, not per-user)
- Matches B2B SaaS patterns

### Why Better Auth's subscription table?
- Built-in `referenceId` field supports org-based billing
- Built-in webhook handling
- No need for custom `organization_subscription` table
- Consistent with Better Auth patterns

### Why 4-layer permission model?
1. **Plan Features** - Business logic (what's included)
2. **Plan Limits** - Quota enforcement (how much)
3. **RBAC** - Role permissions (who can do what)
4. **RLS** - Data isolation (what data can be seen)

Each layer serves a distinct purpose and can be checked independently.

---

## Next Actions (Prioritized)

1. **Implement `requirePlanFeature()` middleware** - Gate API routes by plan
2. **Implement real usage tracking** - Count projects, members, storage
3. **Define RBAC statements and roles** - Following Better Auth patterns
4. **Create `requirePermission()` middleware** - Combine with plan checks
5. **Add trial management** - Countdown, expiration, grace period

---

## References

- [Better Auth Organization Plugin](https://www.better-auth.com/docs/plugins/organization)
- [Better Auth Stripe Plugin](https://www.better-auth.com/docs/plugins/stripe)
- [Polar Better Auth Integration](https://docs.polar.sh/integrate/better-auth)
- [Drizzle RLS Support](https://orm.drizzle.team/docs/rls)
