# Billing

This document covers the billing and subscription system supporting both **Stripe** and **Polar** as payment providers for SaaS subscriptions.

## Table of Contents

- [Overview](#overview)
- [Provider Abstraction Layer](#provider-abstraction-layer)
- [Configuration](#configuration)
- [Stripe Integration](#stripe-integration)
- [Polar Integration](#polar-integration)
- [Webhook Development Setup](#webhook-development-setup)
- [Frontend Integration](#frontend-integration)
- [Multi-Provider Support](#multi-provider-support)
- [Fail-Fast Validation](#fail-fast-validation)
- [Subscription Plans](#subscription-plans)
- [Trial Configuration](#trial-configuration)
- [Signup Flows & Plan Assignment](#signup-flows--plan-assignment)
- [Subscription Middleware](#subscription-middleware)
- [Feature-Based Access Control](#feature-based-access-control)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Production Checklist](#production-checklist)
- [Audit Logging](#audit-logging)
- [Database Schema](#database-schema)
- [Key Files](#key-files)
- [Trial & Subscription Lifecycle Testing](#trial--subscription-lifecycle-testing)

---

## Overview

The application supports two payment providers:

| Provider | Best For | Features |
|----------|----------|----------|
| **Stripe** | Global payments | Checkout, subscriptions, invoicing |
| **Polar** | Open source projects | Developer-focused, open source friendly |

The active provider is configured via `NUXT_PAYMENT` environment variable.

---

## Provider Abstraction Layer

The application uses a provider-agnostic architecture that allows multiple payment providers to work simultaneously with automatic fallback support.

### Architecture Benefits

- **Provider Agnostic**: Easy to add new payment providers without changing business logic
- **Fail-Safe**: Automatic fallback to backup providers when primary fails
- **Type Safe**: Full TypeScript support with unified interfaces
- **Configurable**: Runtime configuration of active providers
- **Testable**: Clean interfaces for easy testing

### Provider Interface

All payment providers implement the `SubscriptionProvider` interface:

```typescript
interface SubscriptionProvider {
  readonly name: string
  readonly displayName: string
  
  getSubscriptionState(userId: string): Promise<SubscriptionState | null>
  isActive(subscription: SubscriptionState): boolean
  getSubscriptionTier(subscription: SubscriptionState): string | undefined
  createCustomer(user: User): Promise<Customer>
  updateCustomer(customerId: string, data: Partial<Customer>): Promise<Customer>
  isConfigured(): boolean
  getConfig(): Record<string, any>
}
```

### Available Providers

#### Stripe Provider
- **File**: `layers/shared/app/providers/StripeProvider.ts`
- **Interface**: Implements Better Auth Stripe subscription API
- **Features**: Subscription management, customer creation, webhook handling

#### Polar Provider  
- **File**: `layers/shared/app/providers/PolarProvider.ts`
- **Interface**: Implements Better Auth Polar customer API
- **Features**: Customer state, subscription management, webhook handling

### Provider Registry

The `ProviderManager` class handles provider registration and fallback logic:

```typescript
import { getProviderManager } from '#layers/shared/app/providers'

const manager = getProviderManager()
const result = await manager.validateSubscription(user, {
  enableFallback: true,
  throwOnFailure: true
})
```

### Subscription State

All providers return a unified `SubscriptionState` object:

```typescript
interface SubscriptionState {
  isActive: boolean
  tier?: string
  expiresAt?: Date
  provider: string
  rawData?: any
  metadata?: Record<string, any>
  status?: 'active' | 'trialing' | 'canceled' | 'past_due' | 'unpaid'
  createdAt?: Date
  renewsAt?: Date
}
```

---

## Configuration

### Environment Variables

```env
# Payment provider selection
NUXT_PAYMENT=stripe  # or 'polar'

# Stripe
NUXT_STRIPE_SECRET_KEY=sk_test_...
NUXT_STRIPE_WEBHOOK_SECRET=whsec_...
NUXT_STRIPE_PRICE_ID_PRO_MONTH=price_...
NUXT_STRIPE_PRICE_ID_PRO_YEAR=price_...

# Polar
NUXT_POLAR_SERVER=sandbox  # or 'production'
NUXT_POLAR_ACCESS_TOKEN=polar_...
NUXT_POLAR_WEBHOOK_SECRET=...
NUXT_POLAR_PRODUCT_ID_PRO_MONTH=prod_...
NUXT_POLAR_PRODUCT_ID_PRO_YEAR=prod_...
```

---

## Stripe Integration

### Setup

**File:** `server/utils/stripe.ts`

```typescript
import { stripe } from '@better-auth/stripe'
import Stripe from 'stripe'

const createStripeClient = () => {
  return new Stripe(runtimeConfig.stripeSecretKey!)
}

export const setupStripe = () => stripe({
  stripeClient: createStripeClient(),
  stripeWebhookSecret: runtimeConfig.stripeWebhookSecret,
  // Don't create customers automatically on signup (Better Auth recommended pattern)
  // Customers are created on-demand via checkout plugin when users subscribe
  // This prevents unnecessary customer records for sys-admins and trial users
  createCustomerOnSignUp: false,
  
  subscription: {
    enabled: true,
    plans: [
      {
        name: 'pro-monthly',
        priceId: runtimeConfig.stripePriceIdProMonth,
        freeTrial: {
          days: 14,
          onTrialStart: async (subscription) => {
            await addPaymentLog('trial_start', subscription)
          }
        }
      },
      {
        name: 'pro-yearly',
        priceId: runtimeConfig.stripePriceIdProYear,
        freeTrial: { days: 14 }
      }
    ],
    
    // Subscription lifecycle hooks
    onSubscriptionComplete: async ({ subscription }) => {
      await addPaymentLog('subscription_created', subscription)
    },
    onSubscriptionUpdate: async ({ subscription }) => {
      await addPaymentLog('subscription_updated', subscription)
    },
    onSubscriptionCancel: async ({ subscription }) => {
      await addPaymentLog('subscription_canceled', subscription)
    }
  }
})
```

### Webhook Handling

Stripe webhooks are automatically handled by Better Auth at:
```
POST /api/auth/stripe/webhooks
```

---

## Polar Integration

### Setup

**File:** `server/utils/polar.ts`

```typescript
import { checkout, polar, portal, usage, webhooks } from '@polar-sh/better-auth'
import { Polar } from '@polar-sh/sdk'

const createPolarClient = () => {
  return new Polar({
    accessToken: runtimeConfig.polarAccessToken,
    server: runtimeConfig.polarServer as 'sandbox' | 'production'
  })
}

export const setupPolar = () => polar({
  client: createPolarClient(),
  // Don't create customers automatically on signup (Better Auth recommended pattern)
  // Customers are created on-demand via checkout plugin when users subscribe
  // This prevents unnecessary customer records for sys-admins and trial users
  createCustomerOnSignUp: false,
  
  use: [
    checkout({
      products: [
        { productId: runtimeConfig.polarProductIdProMonth, slug: 'pro-monthly' },
        { productId: runtimeConfig.polarProductIdProYear, slug: 'pro-yearly' }
      ],
      successUrl: '/',
      authenticatedUsersOnly: true
    }),
    portal(),
    usage(),
    webhooks({
      secret: runtimeConfig.polarWebhookSecret,
      onPayload: async (payload) => {
        await addPaymentLog(payload.type || '', payload.data)
      }
    })
  ]
})
```

### Webhook Handling

Polar webhooks are handled at:
```
POST /api/auth/polar/webhooks
```

**Important:** The path is `/webhooks` (plural), not `/webhook`.

### Customer Creation Flow (On-Demand Pattern)

**Important:** This application uses the **Better Auth recommended pattern** for customer creation:

```typescript
// server/utils/polar.ts & server/utils/stripe.ts
createCustomerOnSignUp: false  // Customers created on-demand, not automatically
```

**Why On-Demand?**
- System admins (`role='sys-admin'`) never need payment customers
- Avoids unnecessary API calls for users who never subscribe
- Customers created only when users actually attempt to subscribe

**Customer Creation Timeline:**

```
User Signup
    ↓
Better Auth creates user in database
    ↓
NO customer created in Stripe/Polar (deferred)
    ↓
User attempts to subscribe (clicks checkout)
    ↓
Better Auth checkout plugin detects no customer exists
    ↓
Checkout plugin automatically creates customer in Stripe/Polar
    ↓
Customer linked to user via external_id
    ↓
Checkout proceeds with subscription
```

**Polar Two-Step Webhook Process:**

When a customer IS created (during checkout), Polar sends:

1. **`customer.created`** - Fires immediately with `external_id: null`
2. **`customer.updated`** or **`customer.state_changed`** - Fires shortly after with `external_id` set

The `polar_customer_id` is linked to the user when a webhook with `external_id` is received.

**Fallback Functions:**

For migrations or edge cases, manual customer creation is available:

```typescript
// server/utils/polar.ts
export const ensurePolarCustomer = async (user: BetterAuthUser) => {
  // Creates customer if doesn't exist, returns existing if found
}

// server/utils/stripe.ts
export const ensureStripeCustomer = async (user: User) => {
  // Creates customer if doesn't exist, returns existing if found
}
```

These are called by `/api/admin/maintenance/ensure-payment-customers` for bulk operations.

---

## Webhook Development Setup

For local development, you need a tunnel to receive webhooks from Polar/Stripe.

### Using Ngrok (Recommended)

1. **Install ngrok:**
   ```bash
   winget install ngrok.ngrok  # Windows
   brew install ngrok          # macOS
   ```

2. **Configure auth token:**
   ```bash
   ngrok config add-authtoken YOUR_AUTH_TOKEN
   ```

3. **Start tunnel:**
   ```bash
   ngrok http 3000
   ```

4. **Update Polar webhook URL:**
   ```
   https://YOUR-NGROK-URL.ngrok-free.dev/api/auth/polar/webhooks
   ```

### Nuxt Configuration

Add ngrok domain to allowed hosts in `nuxt.config.ts`:

```typescript
vite: {
  server: {
    allowedHosts: ['.ngrok-free.dev', '.loca.lt', 'localhost']
  }
}
```

### Troubleshooting Webhooks

| Issue | Cause | Solution |
|-------|-------|----------|
| 404 Not Found | Wrong path | Use `/webhooks` (plural) |
| 500 Error | Invalid signature | Check `NUXT_POLAR_WEBHOOK_SECRET` |
| polar_customer_id null | Missed webhook | Retry `customer.state_changed` in Polar dashboard |
| Rate limit | Too many requests | Wait 1 minute, only use ngrok for webhooks |

See `docs/implementation/ngrok-webhook-setup.md` for detailed setup guide.

---

## Frontend Integration

### Auth Composable with Payments

**File:** `layers/auth/app/composables/useAuth.ts`

```typescript
export function useAuth() {
  const runtimeConfig = useRuntimeConfig()
  const payment = runtimeConfig.public.payment as 'stripe' | 'polar'
  
  const client = createAuthClient({
    plugins: [
      polarClient(),
      stripeClient({ subscription: true })
    ]
  })
  
  const subscriptions = useState<Subscription[]>('auth:subscriptions', () => [])
  const polarState = useState<CustomerState | null>('auth:polarState', () => null)
  
  const fetchSession = async () => {
    // ... fetch session ...
    
    if (user.value) {
      if (payment == 'stripe') {
        const { data } = await client.subscription.list()
        subscriptions.value = data || []
      } else if (payment == 'polar') {
        const { data } = await client.customer.state()
        polarState.value = data
      }
    }
  }
  
  return {
    subscription: client.subscription,
    subscriptions,
    activeStripeSubscription: computed(() => {
      return subscriptions.value.find(
        sub => sub.status === 'active' || sub.status === 'trialing'
      )
    }),
    activePolarSubscriptions: computed(() => {
      return polarState.value?.activeSubscriptions
    }),
    payment,
    client
  }
}
```

### Starting a Subscription

**Stripe:**
```typescript
const { subscription } = useAuth()

await subscription.upgrade({
  plan: 'pro-monthly',
  successUrl: '/subscription/success',
  cancelUrl: '/pricing'
})
```

**Polar:**
```typescript
const { client } = useAuth()

await client.checkout({
  slug: 'pro-monthly'
})
```

### Checking Subscription Status

```vue
<script setup lang="ts">
const { activeStripeSubscription, activePolarSubscriptions, payment } = useAuth()

const hasActiveSubscription = computed(() => {
  if (payment === 'stripe') {
    return !!activeStripeSubscription.value
  } else {
    return activePolarSubscriptions.value?.length > 0
  }
})
</script>

<template>
  <div v-if="hasActiveSubscription">
    <p>You have an active subscription!</p>
  </div>
  <div v-else>
    <NuxtLink to="/pricing">Upgrade to Pro</NuxtLink>
  </div>
</template>
```

---

## Multi-Provider Support

The application supports running multiple payment providers simultaneously with automatic fallback capabilities.

### Configuration

```env
# Multi-provider configuration
NUXT_PAYMENT_PROVIDERS=stripe,polar              # Active providers
NUXT_DEFAULT_PAYMENT_PROVIDER=polar              # Primary provider
NUXT_FALLBACK_PAYMENT_PROVIDERS=stripe            # Backup providers

# Backward compatibility (single provider)
NUXT_PAYMENT=polar                                # Still supported
```

### Provider Priority

1. **Default Provider**: Primary provider for new subscriptions
2. **Fallback Providers**: Backup providers when default fails
3. **Automatic Discovery**: Only configured providers are used

### Fallback Behavior

```typescript
const manager = getProviderManager()

// Try default provider first, then fallbacks
const result = await manager.validateSubscription(user, {
  enableFallback: true,
  throwOnFailure: false  // Don't throw, return validation result
})

if (!result.isValid) {
  console.error('All providers failed:', result.error)
  if (result.usedFallback) {
    console.warn('Used fallback provider:', result.provider)
  }
}
```

### Provider Status

Check which providers are configured and their status:

```typescript
const manager = getProviderManager()
const status = manager.getConfigurationStatus()

console.log(status)
// {
//   stripe: { configured: true, displayName: 'Stripe' },
//   polar: { configured: true, displayName: 'Polar' }
// }
```

---

## Fail-Fast Validation

The application implements fail-fast subscription validation to prevent unauthorized access and provide clear user feedback.

### Validation Flow

1. **Session Check**: Verify user is authenticated
2. **Subscription Validation**: Check active subscription via provider
3. **Fallback Attempt**: Try backup providers if primary fails
4. **Access Decision**: Allow or deny access based on validation result

### Implementation

```typescript
// In useAuth.ts - Provider agnostic validation
const validateSubscription = async (user: User) => {
  const manager = getProviderManager()
  
  try {
    const result = await manager.validateSubscription(user, {
      enableFallback: true,
      throwOnFailure: true  // Fail fast - throw on validation failure
    })
    
    return result
  } catch (error) {
    // Handle validation failure
    await signOut()
    navigateTo('/pricing')
    throw error
  }
}
```

### Error Handling

```typescript
// Validation error types
interface ValidationError {
  type: 'NO_SUBSCRIPTION' | 'INACTIVE_SUBSCRIPTION' | 'PROVIDER_ERROR'
  provider: string
  message: string
  usedFallback: boolean
}

// UI components can check validation status
const { subscriptionStatus, validationError } = useAuth()

if (subscriptionStatus.value === 'required') {
  // Show upgrade prompt
  <UpgradePrompt error={validationError.value} />
}
```

### Subscription Status States

```typescript
type SubscriptionStatus = 'loading' | 'valid' | 'required' | 'error'

// Usage in components
const status = computed(() => {
  if (validating.value) return 'loading'
  if (subscription.value?.isActive) return 'valid'
  if (validationError.value) return 'error'
  return 'required'
})
```

---

## Subscription Plans

### Plan Configuration

Plans are defined in `layers/billing/server/utils/plans.ts`:

```typescript
export const PLANS = {
  free: {
    name: 'free',
    displayName: 'Free Plan',
    price: 0,
    isDefault: true,
    features: {
      maxProjects: 3,
      maxUsers: 1,
      apiAccess: false
    }
  },
  'pro-monthly': {
    name: 'pro-monthly',
    displayName: 'Pro Plan (Monthly)',
    price: 900, // cents
    polarProductId: process.env.NUXT_POLAR_PRODUCT_ID_PRO_MONTH,
    stripeProductId: process.env.NUXT_STRIPE_PRICE_ID_PRO_MONTH,
    features: {
      maxProjects: -1, // unlimited
      maxUsers: -1,
      apiAccess: true
    }
  },
  'pro-yearly': {
    name: 'pro-yearly',
    displayName: 'Pro Plan (Yearly)',
    price: 8640, // cents (20% discount)
    polarProductId: process.env.NUXT_POLAR_PRODUCT_ID_PRO_YEAR,
    stripeProductId: process.env.NUXT_STRIPE_PRICE_ID_PRO_YEAR,
    features: {
      maxProjects: -1,
      maxUsers: -1,
      apiAccess: true
    }
  }
}
```

### Environment Variables

| Plan | Stripe Price ID | Polar Product ID |
|------|-----------------|------------------|
| Pro Monthly | `NUXT_STRIPE_PRICE_ID_PRO_MONTH` | `NUXT_POLAR_PRODUCT_ID_PRO_MONTH` |
| Pro Yearly | `NUXT_STRIPE_PRICE_ID_PRO_YEAR` | `NUXT_POLAR_PRODUCT_ID_PRO_YEAR` |

---

## Trial Configuration

Trial periods are configured via the `NUXT_TRIAL_CONFIG` environment variable using a flexible JSON format.

### Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `enabled` | boolean | `true` | Master switch to enable/disable trials globally |
| `defaultDays` | number | `14` | Default trial days for all paid plans (price > 0) |
| `plans` | object | `{}` | Per-plan trial day overrides |
| `gracePeriodDays` | number | `7` | Grace period for failed payments before downgrade |

### Configuration Examples

**Simple (14-day trial for all paid plans):**
```bash
NUXT_TRIAL_CONFIG={"enabled":true,"defaultDays":14}
```

**Custom per-plan (yearly gets longer trial):**
```bash
NUXT_TRIAL_CONFIG={"enabled":true,"defaultDays":14,"plans":{"pro-yearly":30}}
```

**Disable trials entirely:**
```bash
NUXT_TRIAL_CONFIG={"enabled":false}
```

**Only specific plans get trials:**
```bash
NUXT_TRIAL_CONFIG={"enabled":true,"defaultDays":0,"plans":{"pro-monthly":14}}
```

**Custom grace period (14 days instead of 7):**
```bash
NUXT_TRIAL_CONFIG={"enabled":true,"defaultDays":14,"gracePeriodDays":14}
```

### How It Works

1. **Global Enable/Disable**: Set `enabled: false` to disable all trials
2. **Paid Plans Only**: Free plans (price = 0) never get trials
3. **Default Days**: All paid plans use `defaultDays` unless overridden
4. **Per-Plan Override**: Use `plans` object to set custom days for specific plans
5. **Grace Period**: Failed payments get `gracePeriodDays` before downgrade

### Using Trial Config in Code

```typescript
import { 
  getTrialConfig,
  getTrialDaysForPlan,
  planHasTrial,
  areTrialsEnabled,
  getGracePeriodDays 
} from '#layers/billing/server/utils/trialConfig'

// Check if trials are enabled
if (areTrialsEnabled()) {
  // Get trial days for a specific plan
  const days = getTrialDaysForPlan('pro-monthly', 900) // planName, price
  
  // Check if plan offers trial
  if (planHasTrial('pro-monthly', 900)) {
    // Start trial...
  }
}

// Get grace period
const graceDays = getGracePeriodDays() // default: 7
```

### Key Files

| File | Purpose |
|------|---------|
| `layers/billing/server/utils/trialConfig.ts` | Trial configuration parsing and helpers |
| `layers/billing/server/utils/trialManager.ts` | Trial lifecycle management |
| `layers/billing/server/utils/plans.ts` | Plan definitions with trial helpers |

### Relationship: Trial Config vs Plans vs Payment Gateways

Understanding how trial configuration, local plan definitions, and payment gateway plans work together is crucial:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        CONFIGURATION LAYERS                                  │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────────────────┐    ┌──────────────────────┐                       │
│  │   NUXT_TRIAL_CONFIG  │    │   plans.ts (Local)   │                       │
│  │   (Environment Var)  │    │   Plan Definitions   │                       │
│  ├──────────────────────┤    ├──────────────────────┤                       │
│  │ • enabled: boolean   │    │ • name, displayName  │                       │
│  │ • defaultDays: 14    │    │ • price, currency    │                       │
│  │ • plans: {...}       │◄───│ • features, limits   │                       │
│  │ • gracePeriodDays: 7 │    │ • polarProductId     │                       │
│  └──────────────────────┘    │ • stripePriceId      │                       │
│           │                  └──────────────────────┘                       │
│           │                            │                                     │
│           ▼                            ▼                                     │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                    trialManager.ts                                   │    │
│  │  Combines trial config + plan info to determine trial eligibility   │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                        PAYMENT GATEWAYS                                      │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────────────┐    ┌─────────────────────────┐                 │
│  │      Stripe Plans       │    │      Polar Plans        │                 │
│  ├─────────────────────────┤    ├─────────────────────────┤                 │
│  │ • Price ID              │    │ • Product ID            │                 │
│  │ • Billing interval      │    │ • Billing interval      │                 │
│  │ • Trial period (opt)    │    │ • Trial period (opt)    │                 │
│  │ • Amount                │    │ • Amount                │                 │
│  └─────────────────────────┘    └─────────────────────────┘                 │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

#### What Each Layer Controls

| Layer | What It Controls | Where Configured |
|-------|------------------|------------------|
| **NUXT_TRIAL_CONFIG** | Whether trials are enabled, default days, per-plan overrides, grace period | Environment variable |
| **plans.ts** | Plan metadata, features, limits, price, provider product IDs | Code (version controlled) |
| **Payment Gateway** | Actual billing, payment processing, subscription lifecycle | Stripe/Polar dashboard |

#### Key Principles

1. **Local Config is Source of Truth for Trials**
   - `NUXT_TRIAL_CONFIG` controls trial behavior in your app
   - Payment gateway trial settings are **separate** and may differ
   - Your app manages trial state in the `subscription` table

2. **Payment Gateway Handles Billing Only**
   - Stripe/Polar handle payment collection and subscription billing
   - They don't know about your local trial config
   - Webhook events sync payment status back to your app

3. **Plan IDs Link Local to Gateway**
   - `polarProductId` and `stripePriceId` in `plans.ts` link to gateway products
   - When user upgrades, your app creates a checkout session with the gateway
   - Gateway processes payment and sends webhook to confirm

#### Trial Flow Example

```
1. User signs up with plan=pro-monthly
   │
   ├─► auth.ts checks NUXT_TRIAL_CONFIG via getEffectiveTrialDays()
   │   └─► enabled: true, defaultDays: 14
   │
   ├─► auth.ts creates subscription record with trial
   │   └─► status: 'trialing', trialStart: now, trialEnd: now + 14 days
   │
   └─► User has full access during trial (hasActiveAccess() returns true)
       │
       ├─► Cron job calls POST /api/billing/process-expired daily
       │   │
       │   └─► processExpiredTrials() checks all trialing subscriptions
       │       │
       │       └─► If trialEnd < now:
       │           └─► Downgrade to free plan
       │               └─► status: 'active', plan: 'free'
       │
       └─► User can upgrade anytime via checkout
           └─► Gateway processes payment
               └─► Webhook confirms → status: 'active', plan stays
```

#### Cron Job Setup

To process expired trials automatically, set up a cron job to call:

```bash
# Daily at midnight
curl -X POST https://yourapp.com/api/billing/process-expired \
  -H "Authorization: Bearer $CRON_SECRET"
```

Add `CRON_SECRET` to your environment variables for security.

#### Syncing with Payment Gateways

**Option A: App-Managed Trials (Recommended)**
- Your app controls trial period via `NUXT_TRIAL_CONFIG`
- Payment gateway only handles post-trial billing
- More flexibility, easier to change trial duration

**Option B: Gateway-Managed Trials**
- Configure trial period in Stripe/Polar dashboard
- Gateway handles trial → paid transition
- Less control, but simpler webhook handling

**This project uses Option A** - trials are managed locally for maximum flexibility.

---

## Signup Flows & Plan Assignment

The billing layer supports three signup flows for different use cases.

### Flow 1: Default Plan (Freemium)

New users automatically get the default plan on signup.

```typescript
// No special parameters needed
POST /api/auth/sign-up/email
{
  email: "user@example.com",
  password: "***",
  name: "User Name"
}
// → Assigns plan from DEFAULT_SIGNUP_PLAN env (default: 'free')
```

**How it works:**
- Plan assignment happens in `databaseHooks.user.create.after` in `server/utils/auth.ts`
- This hook fires immediately when the user record is created
- Works even when `requireEmailVerification: true` (no session needed)

**Environment Variable:**
```bash
DEFAULT_SIGNUP_PLAN=free  # or any valid plan name
```

### Flow 2: Pre-Selected Plan (Marketing Site)

User selects a plan on the marketing site before signup.

**Marketing Site Link:**
```html
<a href="/signup?plan=pro-monthly">Get Started with Pro</a>
```

**Signup API Request:**
```typescript
POST /api/auth/sign-up/email
{
  email: "user@example.com",
  password: "***",
  name: "User Name",
  selectedPlan: "pro-monthly"  // ← From query param
}
// → Assigns selected plan instead of default
// → User completes checkout via Polar/Stripe after email verification
// → Webhook syncs subscription status
```

**How it works:**
- Signup page reads `plan` query parameter: `/signup?plan=pro-monthly`
- Passes `selectedPlan` in the signup request body
- `databaseHooks.user.create.after` checks for `selectedPlan` in `ctx.body`
- If valid plan, assigns it; otherwise falls back to default

### Flow 3: Admin Override

System-wide default plan override for special deployments.

```bash
# Set in .env
DEFAULT_SIGNUP_PLAN=pro-monthly
```

**Use Cases:**
- Beta access (all users get pro)
- Enterprise deployment (custom default)
- Trial campaigns

### Plan Assignment Implementation

```typescript
// server/utils/auth.ts
databaseHooks: {
  user: {
    create: {
      after: async (user) => {
        // Assign default plan immediately after user creation
        const { assignPlanToUser } = await import('#layers/billing/server/utils/subscriptionManager')
        const { getDefaultPlan } = await import('#layers/billing/server/utils/plans')
        
        const planToAssign = getDefaultPlan()
        await assignPlanToUser(user.id, planToAssign)
        
        console.log(`[databaseHooks] Assigned plan "${planToAssign}" to new user ${user.id}`)
      }
    }
  }
}
```

**Why databaseHooks instead of hooks.after?**
- `hooks.after` runs after the response, but `ctx.context.newSession` is undefined when `requireEmailVerification: true`
- `databaseHooks.user.create.after` fires immediately when the user record is created, regardless of email verification status

---

## Subscription Middleware

The subscription middleware validates user subscriptions and controls access to protected routes.

### How It Works

```typescript
// layers/auth/app/middleware/subscription.global.ts
export default defineNuxtRouteMiddleware(async (to) => {
  // Skip public routes
  if (isPublicRoute(to.path)) return
  
  // Check subscription status via billing API
  const { data } = await $fetch('/api/billing/status')
  
  if (!data.isValid) {
    return navigateTo('/upgrade')
  }
})
```

### Billing Status API

```bash
curl http://localhost:3000/api/billing/status \
  -H "Cookie: better-auth.session_token=YOUR_SESSION"
```

**Expected Response:**
```json
{
  "success": true,
  "data": {
    "isValid": true,
    "subscription": {
      "plan": "free",
      "status": "active"
    },
    "plan": {
      "name": "free",
      "displayName": "Free Plan",
      "features": {
        "maxProjects": 3,
        "maxUsers": 1,
        "apiAccess": false
      }
    }
  }
}
```

---

## Feature-Based Access Control (4-Layer Permission System)

The billing layer provides a comprehensive 4-layer permission system:

### Layer 1: Plan Features (`requirePlanFeature`)

Check if the organization's plan includes a specific feature.

```typescript
// server/api/protected/api-endpoint.ts
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'

export default defineEventHandler(async (event) => {
  // Throws 403 if plan doesn't include 'api_access'
  await requirePlanFeature(event, 'api_access')
  
  return { message: 'API access granted!' }
})
```

**Available Features** (defined in `layers/billing/server/utils/features.ts`):

| Feature Key | Description | Free | Pro |
|-------------|-------------|------|-----|
| `api_access` | REST API access | ❌ | ✅ |
| `priority_support` | Priority support | ❌ | ✅ |
| `custom_domain` | Custom domain | ❌ | ✅ |
| `advanced_analytics` | Advanced analytics | ❌ | ✅ |
| `audit_log` | Audit log access | ❌ | ✅ |
| `sso` | Single Sign-On | ❌ | ✅ |

### Layer 2: Plan Limits (`requirePlanLimit`)

Check if the organization is within its plan limits.

```typescript
// server/api/projects/create.ts
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'

export default defineEventHandler(async (event) => {
  const currentProjects = await getProjectCount(event)
  
  // Throws 403 if limit exceeded
  await requirePlanLimit(event, 'maxProjects', currentProjects)
  
  return { message: 'Project created!' }
})
```

**Plan Limits:**

| Limit | Free | Pro |
|-------|------|-----|
| `maxProjects` | 3 | Unlimited (-1) |
| `maxUsers` | 1 | Unlimited (-1) |
| `maxStorage` | 100 MB | 10 GB |

### Layer 3: RBAC (`requirePermission`)

Check if the user's role allows the action.

```typescript
// server/api/projects/delete.ts
import { requirePermission } from '~/server/utils/requirePermission'

export default defineEventHandler(async (event) => {
  // Throws 403 if user doesn't have permission
  await requirePermission(event, { project: ['delete'] })
  
  // ... delete project
})
```

### Layer 4: RLS (Database)

Row-Level Security is handled automatically by `createRLSClient()`.

### Complete 4-Layer Example

```typescript
// server/api/projects/create.post.ts
import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'
import { requirePermission } from '~/server/utils/requirePermission'
import { createRLSClient } from '~/server/utils/db-rls'

export default defineEventHandler(async (event) => {
  // Layer 1: Check plan feature
  await requirePlanFeature(event, 'api_access')
  
  // Layer 2: Check plan limits
  const currentProjects = 5 // Get from DB
  await requirePlanLimit(event, 'maxProjects', currentProjects)
  
  // Layer 3: Check RBAC permission
  await requirePermission(event, { project: ['create'] })
  
  // Layer 4: RLS-aware database access
  const client = await createRLSClient(event)
  const [project] = await client.rls(tx => 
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
  
  if (!featureResult.allowed) {
    return { 
      error: featureResult.reason, 
      upgrade: true,
      currentPlan: featureResult.planName 
    }
  }
  
  // ... continue
})
```

### Client-Side Checks

```typescript
import { usePlanFeatures } from '#layers/billing/app/composables/usePlanFeatures'
import { usePermissions } from '#layers/auth/app/composables/usePermissions'

const { hasFeature, withinLimit, planName } = usePlanFeatures()
const { hasPermission, isAdmin } = usePermissions()

// Check plan feature
if (hasFeature('api_access')) {
  // Show API settings
}

// Check plan limit
if (withinLimit('maxProjects', currentProjectCount)) {
  // Show create button
}

// Check RBAC permission
if (hasPermission('project', 'delete')) {
  // Show delete button
}
```

### Key Files

| File | Purpose |
|------|---------|
| `layers/billing/server/utils/features.ts` | Feature definitions and plan mappings |
| `layers/billing/server/utils/requirePlanFeature.ts` | Plan feature middleware |
| `layers/billing/server/utils/requirePlanLimit.ts` | Plan limit middleware |
| `server/utils/permissions.ts` | RBAC statements and roles |
| `server/utils/requirePermission.ts` | RBAC middleware |
| `layers/billing/app/composables/usePlanFeatures.ts` | Client-side plan checks |
| `layers/auth/app/composables/usePermissions.ts` | Client-side RBAC checks |

---

## Testing

### Automated Tests

The billing layer has comprehensive test coverage:

```bash
# Run all tests
npm run test:run

# Run billing-specific tests
npm run test:run tests/integration/billing-signup-flow.test.ts
npm run test:run tests/unit/billing-plans.test.ts

# Watch mode
npm run test:watch

# With coverage
npm run test:coverage
```

**Test Files:**
| File | Purpose |
|------|---------|
| `tests/unit/billing-plans.test.ts` | Plan definitions, validation, lookup |
| `tests/unit/billing-subscription-manager.test.ts` | Subscription manager (mocked) |
| `tests/unit/billing-api.test.ts` | API endpoints (mocked) |
| `tests/integration/billing-signup-flow.test.ts` | Signup flow integration |

**What's Covered by Automated Tests:**
- Plan definitions and metadata
- Plan validation and lookup (`isValidPlan`, `getPlan`, `getDefaultPlan`)
- Default plan assignment logic
- Pre-selected plan flow
- Admin override via environment
- Signup request parameter handling
- Plan feature differences
- Pricing structure

**Requires Manual/E2E Testing:**
- Database operations (`assignPlanToUser`, `getUserSubscription`)
- API endpoint authentication
- Webhook integration with Polar/Stripe
- Middleware subscription validation
- Feature-based access control in real requests

### Manual Testing

#### Test Default Plan Assignment

```bash
# After signup, verify subscription was created
curl http://localhost:3000/api/billing/status \
  -H "Cookie: better-auth.session_token=YOUR_SESSION"
```

**Expected:** `plan = 'free'`, `status = 'active'`

#### Test Pre-Selected Plan

```bash
# Signup with pre-selected plan
curl -X POST http://localhost:3000/api/auth/sign-up/email \
  -H "Content-Type: application/json" \
  -d '{
    "email": "test@example.com",
    "password": "SecurePass123!",
    "name": "Test User",
    "selectedPlan": "pro-monthly"
  }'
```

**Expected:** `plan = 'pro-monthly'`, `status = 'active'`

#### Test Subscription Middleware

1. Sign in with valid subscription
2. Navigate to protected page → Access granted
3. Manually set subscription status to 'canceled':
   ```sql
   UPDATE subscription SET status = 'canceled' WHERE reference_id = 'user_id';
   ```
4. Refresh page → Redirect to `/upgrade`

#### List Available Plans

```bash
curl http://localhost:3000/api/billing/plans
```

### Test Maintenance

When adding new plans or features:
1. Update `layers/billing/server/utils/plans.ts`
2. Add corresponding tests in `tests/unit/billing-plans.test.ts`
3. Update integration tests if signup flow changes
4. Run full test suite to verify no regressions

---

## Troubleshooting

### Issue: "No subscription found" after signup

**Cause:** Plan assignment hook failed

**Debug:**
1. Check server logs for errors during signup
2. Verify billing layer imports are working
3. Check database for subscription record

**Fix:** Manually assign plan:
```sql
INSERT INTO subscription (id, plan, reference_id, status, period_start)
VALUES (gen_random_uuid(), 'free', 'user_id', 'active', NOW());
```

### Issue: Middleware redirects to /upgrade for valid subscription

**Cause:** API endpoint returning wrong status

**Debug:**
1. Call `/api/billing/status` directly
2. Check response structure
3. Verify subscription exists in database

**Fix:** Check middleware is reading `data.isValid` correctly

### Issue: Webhook not syncing subscription

**Cause:** Product ID mismatch

**Debug:**
1. Check Polar webhook payload for `product.id`
2. Verify it matches env variable
3. Check server logs for "No plan found for polar product ID"

**Fix:** Update env variables with correct Polar product IDs

---

## Production Checklist

- [ ] Set `DEFAULT_SIGNUP_PLAN` in production env
- [ ] Configure production Polar/Stripe webhooks with correct URLs
- [ ] Test all three signup flows in staging
- [ ] Monitor subscription creation logs
- [ ] Set up alerts for failed plan assignments
- [ ] Verify webhook secrets are set correctly

---

## Audit Logging

All payment events are logged to the `audit_log` table:

```typescript
const addPaymentLog = async (action: string, subscription: Subscription) => {
  await logAuditEvent({
    userId: user.id,
    category: 'payment',
    action: `${action}:${subscription.plan}`,
    targetType: 'stripeCustomerId',
    targetId: subscription.stripeCustomerId,
    status: 'success'
  })
}
```

**Logged Events:**
- Trial started/ended
- Subscription created/updated/canceled
- Polar checkout events

---

## Database Schema

**Subscription Table:**
```typescript
export const subscription = pgTable('subscription', {
  id: uuid('id').primaryKey(),
  plan: text('plan').notNull(),
  referenceId: text('reference_id').notNull(),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  status: text('status').default('incomplete'),
  periodStart: timestamp('period_start'),
  periodEnd: timestamp('period_end'),
  trialStart: timestamp('trial_start'),
  trialEnd: timestamp('trial_end'),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false),
  seats: integer('seats')
})
```

**User Table (payment fields):**
```typescript
stripeCustomerId: text('stripe_customer_id'),
polarCustomerId: text('polar_customer_id')
```

---

## Key Files

| File | Purpose |
|------|---------|
| `server/utils/stripe.ts` | Stripe configuration and helpers |
| `server/utils/polar.ts` | Polar configuration and helpers |
| `server/utils/auth.ts` | Payment plugins integration |
| `server/database/schema/auth.ts` | Subscription table schema |
| `layers/auth/app/composables/useAuth.ts` | Frontend payment integration |

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Authentication](./01-authentication.md) - User management
- [Database](./02-database.md) - Schema details

---

## External Resources

- [Stripe Documentation](https://stripe.com/docs)
- [Polar Documentation](https://docs.polar.sh/)
- [Better Auth Stripe Plugin](https://www.better-auth.com/docs/plugins/stripe)
- [Better Auth Polar Plugin](https://www.better-auth.com/docs/plugins/polar)


## Trial & Subscription Lifecycle Testing

This section covers comprehensive testing for Phase 4: Trial Management, Subscription Lifecycle, and Webhook Idempotency.

**In this section:**
- [Quick Start](#quick-start)
- [Unit Tests](#unit-tests)
- [Integration Tests](#integration-tests)
- [Manual Testing (Trials)](#manual-testing-trials)
- [Test Scenarios](#test-scenarios)
- [Troubleshooting (Trials)](#troubleshooting-trials)

### Quick Start

```bash
# Run all trial and subscription tests
pnpm vitest run tests/unit/trial-manager.test.ts \
  tests/unit/subscription-lifecycle.test.ts \
  tests/unit/webhook-idempotency.test.ts

# Run with verbose output
pnpm vitest run --reporter=verbose tests/unit/trial-manager.test.ts

# Run in watch mode during development
pnpm vitest --watch tests/unit/trial-manager.test.ts
```

#### Database Migration

Before testing, ensure the `processed_webhook` table exists:

```bash
# Generate migration
pnpm db:generate

# Apply migration
pnpm db:migrate
```

### Unit Tests

#### Test Files Overview

| Test File | Coverage | Tests |
|-----------|----------|-------|
| `trial-manager.test.ts` | Trial tracking, expiration, grace periods | ~15 tests |
| `subscription-lifecycle.test.ts` | Upgrade, downgrade, cancellation flows | ~15 tests |
| `webhook-idempotency.test.ts` | Duplicate prevention, event logging | ~10 tests |

#### Trial Manager Tests (`trial-manager.test.ts`)

**What's tested:**
- `getTrialStatus()` - Returns correct trial state
- `startTrial()` - Initiates trial with correct dates
- `hasActiveAccess()` - Determines access based on status
- Grace period calculations

**Key test cases:**

```typescript
// Test trialing status with days remaining
it('should return trialing status with days remaining', async () => {
  // Mock subscription with future trial end
  const result = await getTrialStatus('org-123')
  expect(result.isTrialing).toBe(true)
  expect(result.daysRemaining).toBeGreaterThan(0)
})

// Test expired trial
it('should return expired status when trial has ended', async () => {
  // Mock subscription with past trial end
  const result = await getTrialStatus('org-123')
  expect(result.isExpired).toBe(true)
})

// Test grace period
it('should return grace period status for past_due', async () => {
  // Mock past_due subscription
  const result = await getTrialStatus('org-123')
  expect(result.isInGracePeriod).toBe(true)
})
```

#### Subscription Lifecycle Tests (`subscription-lifecycle.test.ts`)

**What's tested:**
- `getChangeType()` - Determines upgrade/downgrade/same
- `handleUpgrade()` - Immediate plan upgrade
- `handleDowngrade()` - Scheduled or immediate downgrade
- `handleCancellation()` - Cancel at period end or immediately
- `handlePaymentFailure()` / `handlePaymentSuccess()` - Status changes

**Key test cases:**

```typescript
// Test upgrade detection
it('should return "upgrade" when moving to higher price plan', async () => {
  expect(getChangeType('free', 'pro-monthly')).toBe('upgrade')
})

// Test immediate upgrade
it('should upgrade successfully with immediate effect', async () => {
  const result = await handleUpgrade('org-123', 'pro-monthly')
  expect(result.effectiveImmediately).toBe(true)
})

// Test scheduled downgrade
it('should schedule downgrade for future date', async () => {
  const result = await handleDowngrade('org-123', 'free', { 
    effectiveDate: futureDate 
  })
  expect(result.effectiveImmediately).toBe(false)
})
```

#### Webhook Idempotency Tests (`webhook-idempotency.test.ts`)

**What's tested:**
- `isWebhookProcessed()` - Checks for duplicate events
- `markWebhookProcessed()` - Records processed events
- `processWebhookIdempotent()` - Full idempotent processing flow

**Key test cases:**

```typescript
// Test duplicate detection
it('should skip already processed webhooks', async () => {
  const handler = vi.fn()
  const result = await processWebhookIdempotent('evt_123', 'stripe', 'test', handler)
  expect(result.skipped).toBe(true)
  expect(handler).not.toHaveBeenCalled()
})

// Test new webhook processing
it('should process new webhooks and mark as processed', async () => {
  const handler = vi.fn()
  const result = await processWebhookIdempotent('evt_456', 'stripe', 'test', handler)
  expect(result.processed).toBe(true)
  expect(handler).toHaveBeenCalled()
})
```

### Integration Tests

#### Testing Trial Flow End-to-End

```typescript
// tests/integration/trial-flow.test.ts
describe('Trial Flow Integration', () => {
  it('should complete full trial lifecycle', async () => {
    // 1. Start trial
    const { startTrial } = await import('#layers/billing/server/utils/trialManager')
    const result = await startTrial('org-123', 'pro-monthly')
    expect(result.success).toBe(true)

    // 2. Check trial status
    const { getTrialStatus } = await import('#layers/billing/server/utils/trialManager')
    const status = await getTrialStatus('org-123')
    expect(status.isTrialing).toBe(true)
    expect(status.daysRemaining).toBe(14)

    // 3. Verify access
    const { hasActiveAccess } = await import('#layers/billing/server/utils/trialManager')
    expect(hasActiveAccess('trialing', null, status.trialEnd)).toBe(true)
  })
})
```

#### Testing Subscription Changes

```typescript
// tests/integration/subscription-changes.test.ts
describe('Subscription Changes Integration', () => {
  it('should handle upgrade then downgrade', async () => {
    const { handleUpgrade, handleDowngrade } = await import(
      '#layers/billing/server/utils/subscriptionLifecycle'
    )

    // Upgrade from free to pro
    const upgradeResult = await handleUpgrade('org-123', 'pro-monthly')
    expect(upgradeResult.changeType).toBe('upgrade')

    // Downgrade from pro to free
    const downgradeResult = await handleDowngrade('org-123', 'free')
    expect(downgradeResult.changeType).toBe('downgrade')
  })
})
```

### Manual Testing (Trials)

#### Testing Trial Banner Component

1. **Start a trial:**
   ```sql
   UPDATE subscription 
   SET status = 'trialing', 
       trial_start = NOW(), 
       trial_end = NOW() + INTERVAL '14 days'
   WHERE reference_id = '<org-id>';
   ```

2. **Navigate to dashboard:**
   ```
   http://localhost:3000/{tenant_slug}/dashboard
   ```

3. **Verify banner shows:**
   - Blue banner with "You have X days left in your trial"
   - "Upgrade Now" button visible

4. **Test urgent state (3 days or less):**
   ```sql
   UPDATE subscription 
   SET trial_end = NOW() + INTERVAL '2 days'
   WHERE reference_id = '<org-id>';
   ```
   - Banner should turn amber/warning color

5. **Test expired state:**
   ```sql
   UPDATE subscription 
   SET trial_end = NOW() - INTERVAL '1 day'
   WHERE reference_id = '<org-id>';
   ```
   - Banner should turn red/error color

#### Testing Grace Period

1. **Set subscription to past_due:**
   ```sql
   UPDATE subscription 
   SET status = 'past_due', 
       period_end = NOW() - INTERVAL '3 days'
   WHERE reference_id = '<org-id>';
   ```

2. **Verify access still works** (within 7-day grace period)

3. **Test grace period expiration:**
   ```sql
   UPDATE subscription 
   SET period_end = NOW() - INTERVAL '10 days'
   WHERE reference_id = '<org-id>';
   ```

4. **Verify access is blocked** (past 7-day grace period)

#### Testing Webhook Idempotency

1. **Send a test webhook:**
   ```bash
   curl -X POST http://localhost:3000/api/webhooks/stripe \
     -H "Content-Type: application/json" \
     -H "Stripe-Signature: <signature>" \
     -d '{"id": "evt_test_123", "type": "customer.subscription.created"}'
   ```

2. **Check processed_webhook table:**
   ```sql
   SELECT * FROM processed_webhook WHERE event_id = 'evt_test_123';
   ```

3. **Send same webhook again:**
   - Should be skipped (check server logs)

### Test Scenarios

#### Scenario 1: New User Trial Flow

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | User signs up with `?plan=pro-monthly` | Account created, trial started |
| 2 | Check trial status API | `isTrialing: true`, `daysRemaining: 14` |
| 3 | User accesses Pro features | Access granted |
| 4 | Wait for trial to expire | Status changes to expired |
| 5 | User tries Pro features | Access denied, prompted to upgrade |

#### Scenario 2: Upgrade Flow

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | User on free plan | `plan: 'free'` |
| 2 | User initiates upgrade to Pro | Redirect to checkout |
| 3 | Payment succeeds | `handleUpgrade()` called |
| 4 | Check subscription | `plan: 'pro-monthly'`, immediate access |

#### Scenario 3: Downgrade Flow

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | User on Pro plan | `plan: 'pro-monthly'` |
| 2 | User initiates downgrade | Scheduled for period end |
| 3 | Check subscription | `cancelAtPeriodEnd: true` |
| 4 | Period ends | Auto-downgrade to free |

#### Scenario 4: Payment Failure Recovery

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Payment fails | `status: 'past_due'` |
| 2 | User has 7-day grace period | Access continues |
| 3 | User updates payment | `status: 'active'` restored |
| 4 | If no update after 7 days | Downgrade to free |

#### Scenario 5: Webhook Duplicate Handling

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Webhook received | Processed, logged |
| 2 | Same webhook received again | Skipped, logged as duplicate |
| 3 | Different webhook received | Processed normally |

### Manual Testing Checklist

#### Trial Management

- [ ] **Trial Start**
  - [ ] New signup with trial plan starts trial correctly
  - [ ] Trial end date is 14 days from start
  - [ ] Status is `trialing`

- [ ] **Trial Banner**
  - [ ] Shows correct days remaining
  - [ ] Changes color when urgent (≤3 days)
  - [ ] Shows expired message when trial ends
  - [ ] Upgrade button works

- [ ] **Trial Expiration**
  - [ ] Auto-downgrades to free after trial ends
  - [ ] Pro features become inaccessible
  - [ ] User notified of expiration

#### Subscription Lifecycle

- [ ] **Upgrades**
  - [ ] Upgrade takes effect immediately
  - [ ] New features accessible right away
  - [ ] Billing updated correctly

- [ ] **Downgrades**
  - [ ] Downgrade scheduled for period end
  - [ ] Access continues until period end
  - [ ] Limits applied after downgrade

- [ ] **Cancellations**
  - [ ] Cancel at period end works
  - [ ] Access continues until period end
  - [ ] Immediate cancel downgrades to free

- [ ] **Payment Failures**
  - [ ] Status changes to `past_due`
  - [ ] Grace period allows access
  - [ ] Recovery restores `active` status

#### Webhook Idempotency

- [ ] **Duplicate Prevention**
  - [ ] Same event ID skipped
  - [ ] Different event IDs processed
  - [ ] Both Stripe and Polar supported

- [ ] **Event Logging**
  - [ ] Events recorded in `processed_webhook`
  - [ ] Payload stored correctly
  - [ ] Timestamp recorded

### Troubleshooting (Trials)

**Trial not starting:**
- Check plan has `trial.days` configured
- Verify `assignPlanToUser` is called with `status: 'trialing'`

**Grace period not working:**
- Verify `GRACE_PERIOD_DAYS` constant (default: 7)
- Check `periodEnd` is set on subscription

**Webhooks being duplicated:**
- Ensure `processed_webhook` table exists
- Check `eventId` is being extracted correctly
- Verify provider name matches ('stripe' or 'polar')

#### Debug Queries

```sql
-- Check subscription status
SELECT 
  s.reference_id,
  s.plan,
  s.status,
  s.trial_start,
  s.trial_end,
  s.period_end,
  s.cancel_at_period_end
FROM subscription s
WHERE s.reference_id = '<org-id>';

-- Check processed webhooks
SELECT 
  event_id,
  provider,
  event_type,
  processed_at
FROM processed_webhook
ORDER BY processed_at DESC
LIMIT 10;

-- Find duplicate webhook attempts (in logs)
-- Look for: "[webhookIdempotency] Skipping duplicate"
```

#### Debug Logging

Add these to see what's happening:

```typescript
// In trialManager.ts
console.log('[trialManager] Trial status:', status)
console.log('[trialManager] Days remaining:', daysRemaining)

// In subscriptionLifecycle.ts
console.log('[subscriptionLifecycle] Change type:', changeType)
console.log('[subscriptionLifecycle] Previous plan:', previousPlan)

// In webhookIdempotency.ts
console.log('[webhookIdempotency] Processing event:', eventId)
console.log('[webhookIdempotency] Already processed:', alreadyProcessed)
```

### API Endpoints for Testing

#### Trial Status

```bash
# Get trial status
curl http://localhost:3000/api/billing/trial-status \
  -H "Cookie: <session-cookie>"
```

**Response:**
```json
{
  "isTrialing": true,
  "trialStart": "2024-01-01T00:00:00Z",
  "trialEnd": "2024-01-15T00:00:00Z",
  "daysRemaining": 14,
  "isExpired": false,
  "isInGracePeriod": false,
  "gracePeriodEnd": null
}
```

#### Plan Validation

```bash
# Validate plan name
curl "http://localhost:3000/api/billing/validate-plan?plan=pro-monthly"
```

**Response:**
```json
{
  "valid": true,
  "plan": {
    "name": "pro-monthly",
    "displayName": "Pro Plan (Monthly)",
    "price": 900,
    "interval": "month"
  }
}
```

### Summary

Trial & Subscription testing suite covers:

1. **Unit Tests** (40+ tests)
   - Trial manager functions
   - Subscription lifecycle handlers
   - Webhook idempotency

2. **Integration Tests**
   - Full trial flow
   - Subscription change flows

3. **Manual Testing**
   - UI components (TrialBanner)
   - Database state verification
   - Webhook handling

Run all tests with:
```bash
pnpm vitest run tests/unit/trial-manager.test.ts \
  tests/unit/subscription-lifecycle.test.ts \
  tests/unit/webhook-idempotency.test.ts
```
