# Multi-Provider Payment Setup Guide

> **Status**: ✅ Ready for Production  
> **Last Updated**: 2026-01-03

This guide covers how to switch to the new multi-provider payment system and test it visually.

## 📋 Table of Contents

- [Prerequisites](#prerequisites)
- [Database Migration](#database-migration)
- [Environment Setup](#environment-setup)
- [Configuration Options](#configuration-options)
- [Visual Testing](#visual-testing)
- [Troubleshooting](#troubleshooting)

---

## 🚀 Prerequisites

### Required Dependencies
Make sure you have the following installed:
```bash
npm install better-auth @better-auth/stripe @polar-sh/better-auth @polar-sh/sdk
```

### Database Setup
- PostgreSQL database running
- Database URL configured in environment variables

### Payment Provider Accounts
- Stripe account with API keys
- Polar account with access tokens (if using Polar)

---

## 🗄️ Database Migration

### ✅ Good News: No Schema Changes Required!

The existing database schema already includes the necessary fields for multi-provider support:

```sql
-- Existing user table already has these fields:
stripeCustomerId TEXT
polarCustomerId TEXT
```

### Migration Steps

1. **Backup your database** (recommended):
```bash
pg_dump your_database > backup.sql
```

2. **Run Better Auth migrations** (if not already done):
```bash
npx @better-auth/cli generate
npx @better-auth/cli migrate
```

3. **Verify schema**:
```bash
npx @better-auth/cli schema
```

### What the Migration Does
- Creates Better Auth tables (users, sessions, accounts, etc.)
- Adds payment provider customer ID fields (already present)
- Sets up indexes for performance
- No breaking changes to existing data

---

## ⚙️ Environment Setup

### 1. Update Your `.env` File

Copy from `.env.example` and update with your actual keys:

```bash
cp .env.example .env
```

### 2. Configure Multi-Provider Setup

#### Option A: Multi-Provider (Recommended)
```env
# Multi-provider configuration
NUXT_PAYMENT_PROVIDERS=stripe,polar
NUXT_DEFAULT_PAYMENT_PROVIDER=polar
NUXT_FALLBACK_PAYMENT_PROVIDERS=stripe

# Payment provider credentials
NUXT_STRIPE_SECRET_KEY=sk_test_...
NUXT_STRIPE_WEBHOOK_SECRET=whsec_...
NUXT_POLAR_ACCESS_TOKEN=polar_...
NUXT_POLAR_SERVER=sandbox

# Better Auth
NUXT_BETTER_AUTH_SECRET=your-secret-key-min-32-chars
```

#### Option B: Single Provider (Backward Compatible)
```env
# Single provider (existing setup still works)
NUXT_PAYMENT=polar

# Polar configuration
NUXT_POLAR_ACCESS_TOKEN=polar_...
NUXT_POLAR_SERVER=sandbox
NUXT_POLAR_WEBHOOK_SECRET=pol_...

# Better Auth
NUXT_BETTER_AUTH_SECRET=your-secret-key-min-32-chars
```

### 3. Required Environment Variables

| Variable | Required | Description |
|----------|-----------|-------------|
| `NUXT_BETTER_AUTH_SECRET` | ✅ | Better Auth secret key |
| `NUXT_PAYMENT_PROVIDERS` | ✅ | Active providers (comma-separated) |
| `NUXT_DEFAULT_PAYMENT_PROVIDER` | ✅ | Primary provider |
| Provider-specific keys | ✅ | Stripe/Polar API keys |

### 4. Optional Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `NUXT_FALLBACK_PAYMENT_PROVIDERS` | `[]` | Backup providers |
| `NUXT_PAYMENT` | `stripe` | Legacy single provider |

---

## 🔧 Configuration Options

### Multi-Provider Configuration Examples

#### Example 1: Stripe Primary, Polar Fallback
```env
NUXT_PAYMENT_PROVIDERS=stripe,polar
NUXT_DEFAULT_PAYMENT_PROVIDER=stripe
NUXT_FALLBACK_PAYMENT_PROVIDERS=polar
```

#### Example 2: Polar Primary, Stripe Fallback
```env
NUXT_PAYMENT_PROVIDERS=stripe,polar
NUXT_DEFAULT_PAYMENT_PROVIDER=polar
NUXT_FALLBACK_PAYMENT_PROVIDERS=stripe
```

#### Example 3: Stripe Only (Single Provider)
```env
NUXT_PAYMENT_PROVIDERS=stripe
NUXT_DEFAULT_PAYMENT_PROVIDER=stripe
NUXT_FALLBACK_PAYMENT_PROVIDERS=
```

### Provider Priority Logic

1. **Default Provider**: First choice for new subscriptions
2. **Fallback Providers**: Used when default fails
3. **Automatic Discovery**: Only configured providers are used

---

## 🧪 Visual Testing Guide

### 1. Start the Development Server

```bash
npm run dev
```

### 2. Test Authentication Flow

#### Step 1: Sign Up / Sign In
1. Navigate to `/signin`
2. Create a new account or sign in
3. Verify session is established

#### Step 2: Check Subscription Status
1. Open browser dev tools
2. Go to Application → Local Storage
3. Look for `auth:subscriptionStatus`
4. Should show: `'loading'` → `'required'` (no subscription)

#### Step 3: Test Provider Discovery
1. In browser console, check provider status:
```javascript
// In browser console
const auth = useNuxtApp().$useAuth()
console.log('Provider Status:', auth.providerStatus.value)
```

Expected output:
```javascript
{
  stripe: { configured: true, displayName: 'Stripe' },
  polar: { configured: true, displayName: 'Polar' }
}
```

### 3. Test Payment Integration

#### Test Stripe Integration
1. Configure Stripe test keys in `.env`
2. Create a test subscription via Stripe dashboard
3. Check if subscription is detected

#### Test Polar Integration  
1. Configure Polar sandbox in `.env`
2. Create a test subscription via Polar dashboard
3. Verify customer state is fetched

#### Test Fallback Behavior
1. Temporarily break primary provider (invalid API key)
2. Try to validate subscription
3. Should fallback to backup provider
4. Check `usedFallback` state in browser console

### 4. Test Fail-Fast Validation

#### Step 1: Access Protected Route
1. Navigate to a protected route (e.g., `/dashboard`)
2. Without subscription, should redirect to `/pricing`

#### Step 2: Check Error Handling
1. Monitor browser console for validation errors
2. Check network tab for API calls
3. Verify graceful error messages

#### Step 3: Test Admin Bypass
1. Set user role to 'admin' in database
2. Access protected routes without subscription
3. Should allow access for admin users

### 5. Test State Management

#### Check Reactive State
```javascript
// In browser console
const auth = useNuxtApp().$useAuth()

console.log('Subscription Status:', auth.subscriptionStatus.value)
console.log('Has Valid Subscription:', auth.hasValidSubscription.value)
console.log('Needs Subscription:', auth.needsSubscription.value)
console.log('Active Provider:', auth.activeProvider.value)
console.log('Used Fallback:', auth.usedFallback.value)
```

#### Expected State Transitions
1. **Initial**: `'loading'`
2. **No Subscription**: `'required'`
3. **Valid Subscription**: `'valid'`
4. **Error**: `'error'`

### 6. Test Server-Side Validation

#### Test Middleware Protection
1. Try accessing API endpoints without subscription
2. Should receive `402 Payment Required` response
3. Check response headers for subscription info

#### Test Helper Functions
Create a test API route to validate helpers:
```typescript
// server/api/test-subscription.ts
import { requireSubscription, checkSubscription } from '~/server/utils/subscriptionValidation'

export default defineEventHandler(async (event) => {
  try {
    // This should throw 402 if no valid subscription
    const result = await requireSubscription(event)
    return { success: true, subscription: result.subscription }
  } catch (error) {
    return { success: false, error: error.message }
  }
})
```

---

## 🔍 Troubleshooting

### Common Issues

#### 1. "No payment providers configured"
**Problem**: Provider manager reports no configured providers
**Solution**: Check environment variables and API keys
```bash
# Check environment variables
echo $NUXT_PAYMENT_PROVIDERS
echo $NUXT_DEFAULT_PAYMENT_PROVIDER
```

#### 2. "Subscription validation failed"
**Problem**: API calls to payment providers failing
**Solution**: Verify API keys and network connectivity
```javascript
// Check provider configuration
const auth = useNuxtApp().$useAuth()
console.log('Provider Status:', auth.providerStatus.value)
```

#### 3. "Fallback not working"
**Problem**: Fallback providers not being used
**Solution**: Ensure fallback providers are configured and working
```env
NUXT_FALLBACK_PAYMENT_PROVIDERS=stripe  # Make sure this is set
```

#### 4. "Database schema errors"
**Problem**: Missing database tables or fields
**Solution**: Run Better Auth migrations
```bash
npx @better-auth/cli migrate
```

### Debug Mode

Enable debug logging:
```typescript
// In useAuth.ts, add temporary logging
console.log('Provider Manager:', providerManager.getConfigurationStatus())
console.log('Runtime Config:', runtimeConfig.public)
```

### Testing Checklist

- [ ] Environment variables configured correctly
- [ ] Database migrations run successfully
- [ ] Provider discovery works
- [ ] Subscription validation functions
- [ ] Fallback behavior works
- [ ] Fail-fast redirects work
- [ ] State management updates correctly
- [ ] Server-side validation works
- [ ] Admin bypass works

---

## 📊 Monitoring

### Key Metrics to Monitor

1. **Subscription Validation Success Rate**
2. **Provider Fallback Usage**
3. **API Response Times**
4. **Error Rates by Provider**

### Browser Console Monitoring

Add this to your app for debugging:
```javascript
// In your main app setup
if (process.env.NODE_ENV === 'development') {
  setInterval(() => {
    const auth = useNuxtApp().$useAuth()
    console.log('Auth State:', {
      subscriptionStatus: auth.subscriptionStatus.value,
      activeProvider: auth.activeProvider.value,
      usedFallback: auth.usedFallback.value,
      hasValidSubscription: auth.hasValidSubscription.value
    })
  }, 5000)
}
```

---

## 🚀 Production Deployment

### Environment Variables for Production
```env
NUXT_PAYMENT_PROVIDERS=stripe,polar
NUXT_DEFAULT_PAYMENT_PROVIDER=polar
NUXT_FALLBACK_PAYMENT_PROVIDERS=stripe
NUXT_STRIPE_SECRET_KEY=sk_live_...
NUXT_STRIPE_WEBHOOK_SECRET=whsec_...
NUXT_POLAR_ACCESS_TOKEN=polar_live_...
NUXT_POLAR_SERVER=production
NUXT_POLAR_WEBHOOK_SECRET=pol_...
NUXT_BETTER_AUTH_SECRET=your-production-secret
```

### Health Checks
- Monitor provider API status
- Check subscription validation success rates
- Track fallback provider usage
- Monitor database performance

---

## ✅ Success Criteria

You'll know the setup is working when:

1. ✅ **Authentication**: Users can sign in/out successfully
2. ✅ **Provider Discovery**: Both providers show as configured
3. ✅ **Subscription Validation**: Validation works with active subscriptions
4. ✅ **Fail-Fast**: Users without subscriptions are redirected to pricing
5. ✅ **Fallback**: System falls back to backup providers when primary fails
6. ✅ **State Management**: Reactive state updates correctly
7. ✅ **Server-Side**: API endpoints are protected by middleware

---

## 🎯 Next Steps

1. **Configure Production API Keys**
2. **Set Up Webhooks** for both providers
3. **Test with Real Subscriptions**
4. **Monitor Performance**
5. **Deploy to Production**

Your multi-provider payment system is now ready! 🚀
