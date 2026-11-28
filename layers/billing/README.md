# Billing Layer

The billing layer manages subscription plans, pricing, and user plan assignments following Better Auth best practices.

## Architecture

### Design Principles

1. **Uses Better Auth's `subscription` table** - No custom schema duplication
2. **Code-based plan definitions** - Plans defined in code for type safety and version control
3. **Independent layer** - Only depends on `shared` layer, not `auth`
4. **Flexible signup flow** - Supports default plans, pre-selected plans, and admin overrides
5. **Feature-based access control** - RBAC integration via plan features

### Current Implementation Notes

**Signup Orchestration**: Plan assignment on signup is currently handled in `server/utils/auth.ts` (app root level) which imports from the billing layer. This is acceptable as app root can orchestrate between layers.

**Tech Debt**: The auth configuration (`server/utils/auth.ts`) should eventually be moved to `layers/auth/server/utils/auth.ts` per Nuxt Layers best practices. See `.windsurf/TECH_DEBT.md` for details.

## Structure

```
layers/billing/
├── server/
│   ├── utils/
│   │   ├── plans.ts                    # Plan definitions & metadata
│   │   └── subscriptionManager.ts      # Subscription operations
│   ├── api/
│   │   └── billing/
│   │       ├── plans.get.ts            # List available plans
│   │       └── status.get.ts           # User's current subscription
│   └── middleware/
│       └── requireFeature.ts           # Feature-based access control
└── README.md
```

## Plan Definitions

Plans are defined in `server/utils/plans.ts`:

```typescript
export const PLANS = {
  free: {
    name: 'free',
    displayName: 'Free Plan',
    price: 0,
    features: {
      maxProjects: 3,
      maxUsers: 1,
      apiAccess: false
    }
  },
  'pro-monthly': {
    name: 'pro-monthly',
    displayName: 'Pro Plan (Monthly)',
    price: 900, // $9.00 in cents
    polarProductId: process.env.NUXT_POLAR_PRODUCT_PRO_MONTH,
    stripePriceId: process.env.NUXT_STRIPE_PRICE_PRO_MONTH,
    features: {
      maxProjects: 50,
      maxUsers: 5,
      apiAccess: true
    }
  }
}
```

## Signup Flows

### Flow 1: Default Plan (Freemium)

```typescript
POST /api/auth/sign-up/email
{
  email: "user@example.com",
  password: "***"
}
// → Assigns plan from DEFAULT_SIGNUP_PLAN env (default: 'free')
```

### Flow 2: Pre-Selected Plan (Marketing Site)

```typescript
POST /api/auth/sign-up/email
{
  email: "user@example.com",
  password: "***",
  selectedPlan: "pro-monthly"  // ← From marketing site
}
// → Assigns selected plan
// → User completes checkout via Polar/Stripe
// → Webhook syncs subscription status
```

### Flow 3: Admin Override

```bash
# Set in .env
DEFAULT_SIGNUP_PLAN=pro-monthly

# All new signups get pro-monthly plan
# Useful for: beta access, enterprise deployments, trials
```

## API Endpoints

### GET /api/billing/plans

List all available subscription plans (public endpoint).

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "name": "free",
      "displayName": "Free Plan",
      "price": 0,
      "features": { ... }
    },
    ...
  ]
}
```

### GET /api/billing/status

Get current user's subscription status (requires authentication).

**Response:**
```json
{
  "success": true,
  "data": {
    "isValid": true,
    "subscription": {
      "id": "...",
      "plan": "pro-monthly",
      "status": "active",
      ...
    },
    "plan": {
      "name": "pro-monthly",
      "displayName": "Pro Plan (Monthly)",
      ...
    },
    "features": {
      "maxProjects": 50,
      "apiAccess": true,
      ...
    }
  }
}
```

## Feature-Based Access Control

### Require Feature

```typescript
import { requireFeature } from '#layers/billing/server/middleware/requireFeature'

export default defineEventHandler(async (event) => {
  // Require API access feature
  await requireFeature(event, 'apiAccess')
  
  // User has access, proceed with API logic
  return { data: 'API response' }
})
```

### Check Plan Limit

```typescript
import { requirePlanLimit } from '#layers/billing/server/middleware/requireFeature'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const projectCount = await getProjectCount(user.id)
  
  // Check if user can create more projects
  await requirePlanLimit(event, 'maxProjects', projectCount + 1)
  
  // User within limits, create project
  return createProject(user.id)
})
```

## Webhook Integration

Polar and Stripe webhooks automatically sync subscriptions:

```typescript
// server/utils/polar.ts
// When subscription.created or subscription.updated webhook fires:

await syncSubscriptionFromProvider(userId, {
  provider: 'polar',
  productId: subscription.product.id,
  subscriptionId: subscription.id,
  customerId: subscription.customer.id,
  status: subscription.status,
  periodStart: new Date(subscription.currentPeriodStart),
  periodEnd: new Date(subscription.currentPeriodEnd)
})
```

## Environment Configuration

```bash
# .env
DEFAULT_SIGNUP_PLAN=free  # or 'pro-monthly', 'pro-yearly'

# Polar product IDs (link plans to external products)
NUXT_POLAR_PRODUCT_PRO_MONTH=prod_...
NUXT_POLAR_PRODUCT_PRO_YEAR=prod_...

# Stripe price IDs
NUXT_STRIPE_PRICE_PRO_MONTH=price_...
NUXT_STRIPE_PRICE_PRO_YEAR=price_...
```

## Customization

### Adding New Plans

Edit `server/utils/plans.ts`:

```typescript
export const PLANS = {
  // ... existing plans
  
  enterprise: {
    name: 'enterprise',
    displayName: 'Enterprise Plan',
    price: 29900, // $299.00
    interval: 'month',
    polarProductId: process.env.NUXT_POLAR_PRODUCT_ENTERPRISE,
    features: {
      maxProjects: -1, // unlimited
      maxUsers: 50,
      apiAccess: true,
      prioritySupport: true,
      customDomain: true,
      sso: true // custom feature
    }
  }
}
```

### Adding Custom Features

1. Add feature to plan definition
2. Use in access control:

```typescript
await requireFeature(event, 'sso')
```

## Integration with Better Auth RBAC

Plans integrate seamlessly with Better Auth's authorization patterns:

```typescript
// Combine role-based and plan-based access control
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  
  // Check role
  if (user.role !== 'admin') {
    throw createError({ statusCode: 403 })
  }
  
  // Check plan feature
  await requireFeature(event, 'advancedAnalytics')
  
  // User is admin with advanced plan
  return getAnalytics()
})
```

## Best Practices

1. **Always validate plan names** - Use `isValidPlan()` before assignment
2. **Handle webhook failures gracefully** - Log errors but don't crash
3. **Use feature flags** - Check features, not plan names
4. **Test all signup flows** - Default, pre-selected, and admin override
5. **Keep plan definitions in sync** - Update Polar/Stripe products when changing plans

## Related Documentation

- [Better Auth Stripe Plugin](https://www.better-auth.com/docs/plugins/stripe)
- [Better Auth Polar Plugin](https://www.better-auth.com/docs/plugins/polar)
- [Layer Architecture](../../docs/code/layers.md)
- [Payment Integration](../../docs/code/03-payments.md)
