# World-Class Billing, Tenant & Permissions Architecture

## Executive Summary

This document defines a production-ready architecture for:
1. **Billing Flow** - Secure payment processing before plan activation
2. **Tenant (Organization) Setup** - Clean onboarding with proper plan assignment
3. **Plan-Based Permissions** - Features gated by subscription tier
4. **RBAC Integration** - Role permissions within plan constraints

## Better Auth Integration

**Important**: This architecture uses Better Auth's built-in Stripe plugin with organization support.
We do NOT need a separate `organization_subscription` table - Better Auth's `subscription` table
already supports organization-based billing via the `referenceId` field.

### Key Better Auth Features Used:
- **`referenceId`** - Set to organization ID (not user ID) for org-based billing
- **`authorizeReference`** - Verify user can manage org's subscription (owner/admin only)
- **`plans[].limits`** - Define plan-specific limits for feature gating
- **Built-in webhook handling** - Subscription lifecycle events
- **Trial management** - Automatic trial tracking, prevents abuse

---

## Core Principles

### 1. Payment Before Access
- **Free tier**: Immediate access, no payment required
- **Paid tiers**: Payment must complete before plan activation
- **Trial**: Time-limited access to paid features, payment required to continue

### 2. Organization-Centric Billing
- Plans are attached to **organizations**, not users
- Users inherit permissions from their org's plan + their role
- One organization = one subscription = one billing entity

### 3. Defense in Depth
- **Frontend**: UI hides features user can't access
- **API**: Middleware validates permissions
- **Database**: RLS enforces data isolation
- **Payment Gateway**: Webhook confirms payment before activation

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           USER JOURNEY                                       │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐              │
│  │  Signup  │───▶│  Verify  │───▶│  Select  │───▶│  Payment │              │
│  │   Form   │    │  Email   │    │   Plan   │    │ (if paid)│              │
│  └──────────┘    └──────────┘    └──────────┘    └──────────┘              │
│       │                               │                │                     │
│       ▼                               ▼                ▼                     │
│  ┌──────────┐                   ┌──────────┐    ┌──────────┐              │
│  │  Create  │                   │  Assign  │    │  Webhook │              │
│  │   Org    │                   │  Plan    │◀───│ Confirms │              │
│  │(pending) │                   │(pending) │    │ Payment  │              │
│  └──────────┘                   └──────────┘    └──────────┘              │
│                                       │                │                     │
│                                       ▼                ▼                     │
│                                 ┌──────────────────────┐                    │
│                                 │   Activate Plan &    │                    │
│                                 │   Grant Permissions  │                    │
│                                 └──────────────────────┘                    │
│                                           │                                  │
│                                           ▼                                  │
│                                 ┌──────────────────────┐                    │
│                                 │   Redirect to Org    │                    │
│                                 │     Dashboard        │                    │
│                                 └──────────────────────┘                    │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Data Model

### Organization Subscription State

```typescript
// Organization has a subscription status
interface OrganizationSubscription {
  organizationId: string
  
  // Current plan
  planId: string              // 'free' | 'starter' | 'pro' | 'enterprise'
  planStatus: PlanStatus      // 'active' | 'pending_payment' | 'past_due' | 'canceled' | 'trialing'
  
  // Billing
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  polarSubscriptionId?: string
  
  // Limits from plan
  maxMembers: number
  maxStorage: number          // in bytes
  maxProjects: number
  
  // Features from plan
  features: string[]          // ['api_access', 'custom_domain', 'sso', 'audit_log']
  
  // Dates
  trialEndsAt?: Date
  currentPeriodStart: Date
  currentPeriodEnd: Date
  canceledAt?: Date
}

type PlanStatus = 
  | 'active'           // Paid and current
  | 'pending_payment'  // Awaiting first payment (for paid plans)
  | 'trialing'         // In trial period
  | 'past_due'         // Payment failed, grace period
  | 'canceled'         // Subscription ended
  | 'free'             // Free tier (no payment needed)
```

### Plan Definition

```typescript
interface Plan {
  id: string
  name: string
  description: string
  
  // Pricing
  priceMonthly: number        // in cents, 0 for free
  priceYearly: number         // in cents, 0 for free
  stripePriceIdMonthly?: string
  stripePriceIdYearly?: string
  polarProductId?: string
  
  // Limits
  limits: {
    members: number           // -1 for unlimited
    storage: number           // in bytes, -1 for unlimited
    projects: number          // -1 for unlimited
    apiRequestsPerMonth: number
  }
  
  // Features (additive - each tier includes previous)
  features: string[]
  
  // Trial
  trialDays: number           // 0 for no trial
  
  // Display
  isPopular: boolean
  sortOrder: number
}

// Example plans
const PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    priceMonthly: 0,
    priceYearly: 0,
    limits: { members: 1, storage: 100_000_000, projects: 3, apiRequestsPerMonth: 1000 },
    features: ['basic_dashboard', 'email_support'],
    trialDays: 0,
    isPopular: false,
    sortOrder: 0
  },
  {
    id: 'starter',
    name: 'Starter',
    priceMonthly: 1900,  // $19/month
    priceYearly: 19000,  // $190/year (2 months free)
    limits: { members: 5, storage: 1_000_000_000, projects: 10, apiRequestsPerMonth: 10000 },
    features: ['basic_dashboard', 'email_support', 'api_access', 'priority_support'],
    trialDays: 14,
    isPopular: true,
    sortOrder: 1
  },
  {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 4900,  // $49/month
    priceYearly: 49000,  // $490/year
    limits: { members: 20, storage: 10_000_000_000, projects: -1, apiRequestsPerMonth: 100000 },
    features: ['basic_dashboard', 'email_support', 'api_access', 'priority_support', 'custom_domain', 'audit_log', 'sso'],
    trialDays: 14,
    isPopular: false,
    sortOrder: 2
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    priceMonthly: 0,     // Custom pricing
    priceYearly: 0,
    limits: { members: -1, storage: -1, projects: -1, apiRequestsPerMonth: -1 },
    features: ['basic_dashboard', 'email_support', 'api_access', 'priority_support', 'custom_domain', 'audit_log', 'sso', 'dedicated_support', 'custom_integrations', 'sla'],
    trialDays: 30,
    isPopular: false,
    sortOrder: 3
  }
]
```

---

## Signup & Billing Flows

### Flow 1: Free Plan Signup

```
User fills signup form (name, email, password, company name, slug)
    │
    ▼
Server creates user (email unverified)
    │
    ▼
Server creates organization with:
  - planId: 'free'
  - planStatus: 'free'
  - No payment required
    │
    ▼
User verifies email
    │
    ▼
Redirect to /{org-slug}/dashboard
```

### Flow 2: Paid Plan Signup (from Pricing Page)

```
User clicks "Start Trial" on pricing page
    │
    ▼
Redirect to /signup?plan=starter
    │
    ▼
User fills signup form
    │
    ▼
Server creates user (email unverified)
    │
    ▼
Server creates organization with:
  - planId: 'starter'
  - planStatus: 'pending_payment'  ← KEY: Not active yet!
    │
    ▼
User verifies email
    │
    ▼
Redirect to /checkout?plan=starter&org={org-id}
    │
    ▼
User enters payment info (Stripe Checkout / Polar)
    │
    ▼
Payment gateway processes payment
    │
    ▼
Webhook received: payment successful
    │
    ▼
Server updates organization:
  - planStatus: 'trialing' (if trial) or 'active'
  - stripeSubscriptionId: '...'
    │
    ▼
Redirect to /{org-slug}/dashboard
```

### Flow 3: Upgrade from Free to Paid

```
User on free plan clicks "Upgrade" in dashboard
    │
    ▼
Show plan comparison modal/page
    │
    ▼
User selects plan (e.g., 'pro')
    │
    ▼
Redirect to /checkout?plan=pro&org={org-id}
    │
    ▼
(Same payment flow as above)
```

### Flow 4: Downgrade / Cancel

```
User clicks "Manage Subscription" in settings
    │
    ▼
Redirect to Stripe Customer Portal / Polar Dashboard
    │
    ▼
User cancels or downgrades
    │
    ▼
Webhook received: subscription updated/canceled
    │
    ▼
Server updates organization:
  - planStatus: 'canceled' (at period end)
  - OR planId: 'free' (immediate downgrade)
```

---

## Permission System

### Three Layers of Access Control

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
│  │ e.g., "Does 'starter' plan have 'api_access'?"          │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if yes)                                                 │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 2: PLAN LIMITS                                     │    │
│  │ Is the org within its plan limits?                       │    │
│  │ e.g., "Has org exceeded 5 members on 'starter'?"        │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if within limits)                                       │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 3: ROLE PERMISSIONS (RBAC)                         │    │
│  │ Does user's role allow this action?                      │    │
│  │ e.g., "Can 'member' role invite new members?"           │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼ (if permitted)                                           │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │ Layer 4: RLS (Database)                                  │    │
│  │ Can user access this specific data?                      │    │
│  │ e.g., "Is user a member of this organization?"          │    │
│  └─────────────────────────────────────────────────────────┘    │
│       │                                                          │
│       ▼                                                          │
│  ✅ Access Granted                                               │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

### Feature Flags by Plan

```typescript
// server/utils/plan-features.ts

export const FEATURES = {
  // Core features (all plans)
  basic_dashboard: { name: 'Dashboard', description: 'Access to main dashboard' },
  email_support: { name: 'Email Support', description: 'Support via email' },
  
  // Starter+ features
  api_access: { name: 'API Access', description: 'REST API access' },
  priority_support: { name: 'Priority Support', description: '24-hour response time' },
  
  // Pro+ features
  custom_domain: { name: 'Custom Domain', description: 'Use your own domain' },
  audit_log: { name: 'Audit Log', description: 'Track all actions' },
  sso: { name: 'SSO', description: 'Single Sign-On integration' },
  
  // Enterprise features
  dedicated_support: { name: 'Dedicated Support', description: 'Named account manager' },
  custom_integrations: { name: 'Custom Integrations', description: 'Custom API integrations' },
  sla: { name: 'SLA', description: '99.9% uptime guarantee' },
} as const

export type FeatureKey = keyof typeof FEATURES
```

### Permission Middleware

```typescript
// server/utils/requirePlanFeature.ts

import type { H3Event } from 'h3'
import { getAuthSession } from './auth'
import { getOrganizationSubscription } from './billing'

/**
 * Middleware to check if org's plan includes a feature
 */
export async function requirePlanFeature(
  event: H3Event,
  feature: FeatureKey
) {
  const session = await getAuthSession(event)
  if (!session?.session?.activeOrganizationId) {
    throw createError({ statusCode: 401, message: 'No active organization' })
  }

  const subscription = await getOrganizationSubscription(
    session.session.activeOrganizationId
  )

  // Check plan status
  if (!['active', 'trialing', 'free'].includes(subscription.planStatus)) {
    throw createError({ 
      statusCode: 402, 
      message: 'Subscription inactive. Please update payment method.' 
    })
  }

  // Check feature access
  if (!subscription.features.includes(feature)) {
    throw createError({ 
      statusCode: 403, 
      message: `This feature requires a higher plan. Current: ${subscription.planId}` 
    })
  }

  return subscription
}

/**
 * Middleware to check plan limits
 */
export async function requirePlanLimit(
  event: H3Event,
  limit: 'members' | 'storage' | 'projects',
  currentUsage: number
) {
  const session = await getAuthSession(event)
  if (!session?.session?.activeOrganizationId) {
    throw createError({ statusCode: 401, message: 'No active organization' })
  }

  const subscription = await getOrganizationSubscription(
    session.session.activeOrganizationId
  )

  const maxAllowed = subscription[`max${limit.charAt(0).toUpperCase() + limit.slice(1)}` as keyof typeof subscription] as number

  // -1 means unlimited
  if (maxAllowed !== -1 && currentUsage >= maxAllowed) {
    throw createError({ 
      statusCode: 403, 
      message: `Plan limit reached. Max ${limit}: ${maxAllowed}. Please upgrade.` 
    })
  }

  return subscription
}
```

### Vue Composable for Plan Features

```typescript
// layers/auth/app/composables/usePlanFeatures.ts

import { computed } from 'vue'
import { useAuth } from './useAuth'

export function usePlanFeatures() {
  const { subscription } = useAuth()

  /**
   * Check if current org's plan has a feature
   */
  const hasFeature = (feature: FeatureKey): boolean => {
    return subscription.value?.features?.includes(feature) ?? false
  }

  /**
   * Check if within plan limit
   */
  const withinLimit = (
    limit: 'members' | 'storage' | 'projects',
    currentUsage: number
  ): boolean => {
    const max = subscription.value?.[`max${limit.charAt(0).toUpperCase() + limit.slice(1)}`]
    if (max === -1) return true // unlimited
    return currentUsage < max
  }

  /**
   * Get remaining quota
   */
  const remainingQuota = (
    limit: 'members' | 'storage' | 'projects',
    currentUsage: number
  ): number | 'unlimited' => {
    const max = subscription.value?.[`max${limit.charAt(0).toUpperCase() + limit.slice(1)}`]
    if (max === -1) return 'unlimited'
    return Math.max(0, max - currentUsage)
  }

  /**
   * Is subscription active (can use features)
   */
  const isActive = computed(() => {
    const status = subscription.value?.planStatus
    return ['active', 'trialing', 'free'].includes(status ?? '')
  })

  /**
   * Is in trial period
   */
  const isTrialing = computed(() => {
    return subscription.value?.planStatus === 'trialing'
  })

  /**
   * Days left in trial
   */
  const trialDaysLeft = computed(() => {
    if (!isTrialing.value || !subscription.value?.trialEndsAt) return 0
    const now = new Date()
    const trialEnd = new Date(subscription.value.trialEndsAt)
    const diff = trialEnd.getTime() - now.getTime()
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
  })

  return {
    hasFeature,
    withinLimit,
    remainingQuota,
    isActive,
    isTrialing,
    trialDaysLeft,
    subscription
  }
}
```

---

## Database Schema Updates

### Organization Subscription Table

```typescript
// server/database/schema/organization.ts

export const organizationSubscription = pgTable('organization_subscription', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().unique()
    .references(() => organization.id, { onDelete: 'cascade' }),
  
  // Plan
  planId: text('plan_id').notNull().default('free'),
  planStatus: text('plan_status').notNull().default('free'),
  // 'active' | 'pending_payment' | 'trialing' | 'past_due' | 'canceled' | 'free'
  
  // Payment provider references
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  polarCustomerId: text('polar_customer_id'),
  polarSubscriptionId: text('polar_subscription_id'),
  
  // Limits (denormalized from plan for performance)
  maxMembers: integer('max_members').notNull().default(1),
  maxStorage: bigint('max_storage', { mode: 'number' }).notNull().default(100_000_000),
  maxProjects: integer('max_projects').notNull().default(3),
  
  // Features (denormalized from plan)
  features: text('features').array().notNull().default([]),
  
  // Dates
  trialEndsAt: timestamp('trial_ends_at'),
  currentPeriodStart: timestamp('current_period_start').defaultNow(),
  currentPeriodEnd: timestamp('current_period_end'),
  canceledAt: timestamp('canceled_at'),
  
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  // RLS: Members can view their org's subscription
  pgPolicy('org_subscription_select', {
    for: 'select',
    to: authenticatedRole,
    using: sql`
      EXISTS (
        SELECT 1 FROM member 
        WHERE member.organization_id = ${table.organizationId} 
        AND member.user_id = auth.user_id()
      )
    `,
  }),
  // RLS: Only owners can update subscription
  pgPolicy('org_subscription_update', {
    for: 'update',
    to: authenticatedRole,
    using: sql`
      EXISTS (
        SELECT 1 FROM member 
        WHERE member.organization_id = ${table.organizationId} 
        AND member.user_id = auth.user_id()
        AND member.role = 'owner'
      )
    `,
  }),
])
```

---

## API Endpoints

### Billing Endpoints

```
POST /api/billing/create-checkout-session
  - Creates Stripe/Polar checkout session
  - Requires: planId, organizationId, billingPeriod (monthly/yearly)
  - Returns: checkoutUrl

POST /api/billing/create-portal-session
  - Creates Stripe Customer Portal session
  - Requires: organizationId
  - Returns: portalUrl

POST /api/billing/webhook
  - Handles payment provider webhooks
  - Updates organization subscription status

GET /api/billing/subscription
  - Returns current org's subscription details

GET /api/billing/usage
  - Returns current usage vs limits
```

### Organization Endpoints

```
GET /api/org/check-slug?slug=xxx
  - Check if slug is available
  - Public endpoint (no auth required)

POST /api/org/create
  - Create organization (handled by Better Auth)

GET /api/org/current
  - Get current active organization details + subscription
```

---

## Implementation Checklist

### Phase 1: Data Model ✅ COMPLETE
- [x] Create `organization_subscription` table migration
- [x] Define PLANS constant with all tiers (`layers/billing/server/utils/plans.ts`)
- [x] Define FEATURES constant (`layers/billing/server/utils/features.ts`)
- [x] Update organization creation to include subscription

### Phase 2: Billing Integration ✅ COMPLETE
- [x] Create checkout session endpoint
- [x] Create customer portal endpoint
- [x] Implement webhook handlers for:
  - [x] `checkout.session.completed`
  - [x] `customer.subscription.updated`
  - [x] `customer.subscription.deleted`
  - [x] `invoice.payment_failed`
- [x] Update signup flow for paid plans

### Phase 3: Permission System ✅ COMPLETE
- [x] Create `requirePlanFeature` middleware (`layers/billing/server/utils/requirePlanFeature.ts`)
- [x] Create `requirePlanLimit` middleware (`layers/billing/server/utils/requirePlanLimit.ts`)
- [x] Create `usePlanFeatures` composable (`layers/billing/app/composables/usePlanFeatures.ts`)
- [x] Create `requirePermission` middleware (`server/utils/requirePermission.ts`)
- [x] Create `usePermissions` composable (`layers/auth/app/composables/usePermissions.ts`)
- [x] Define RBAC roles and permissions (`server/utils/permissions.ts`)
- [ ] Add feature gates to existing features (in progress)

### Phase 4: UI Updates (Week 4)
- [x] Create upgrade modal/page
- [x] Create billing settings page with nested routes
- [ ] Update pricing page with accurate plans
- [ ] Add usage indicators in dashboard
- [ ] Add trial countdown banner

---

## Security Considerations

### 1. Never Trust Client-Side Plan Checks
Always verify on server:
```typescript
// ❌ BAD: Client sends plan info
const { planId } = await readBody(event)

// ✅ GOOD: Server fetches plan from DB
const subscription = await getOrganizationSubscription(orgId)
```

### 2. Webhook Signature Verification
Always verify webhook signatures:
```typescript
const signature = getHeader(event, 'stripe-signature')
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
const event = stripe.webhooks.constructEvent(body, signature, webhookSecret)
```

### 3. Idempotent Webhook Handling
Handle duplicate webhooks gracefully:
```typescript
// Store processed webhook IDs
const processed = await db.select()
  .from(processedWebhooks)
  .where(eq(processedWebhooks.eventId, event.id))

if (processed.length > 0) {
  return { received: true, duplicate: true }
}
```

### 4. Grace Period for Failed Payments
Don't immediately revoke access:
```typescript
// Give 7-day grace period for past_due
if (subscription.planStatus === 'past_due') {
  const gracePeriodEnd = addDays(subscription.lastPaymentAttempt, 7)
  if (new Date() < gracePeriodEnd) {
    // Still allow access
  }
}
```

---

## References

- [Stripe Billing Best Practices](https://stripe.com/docs/billing/subscriptions/overview)
- [Polar Subscription API](https://docs.polar.sh/api)
- [Better Auth Organization Plugin](https://www.better-auth.com/docs/plugins/organization)
- [SaaS Billing Patterns](https://www.enterpriseready.io/features/billing/)
