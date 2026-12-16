# Authentication

This document details the authentication system built on [Better Auth](https://www.better-auth.com/), covering user registration, login, session management, and social authentication.

## Table of Contents

- [Overview](#overview)
- [Configuration](#configuration)
- [Authentication Methods](#authentication-methods)
- [Session Management](#session-management)
- [Authorization & Middleware](#authorization--middleware)
- [Frontend Integration](#frontend-integration)
- [Audit Logging](#audit-logging)
- [Key Files](#key-files)

---

## Overview

The authentication system uses **Better Auth** as the core framework, integrated with:

- **Drizzle ORM** for database persistence
- **Redis** for session caching (secondary storage)
- **Resend** for transactional emails
- **Stripe/Polar** plugins for payment integration
- **Social providers** (GitHub, Google)

The auth layer is located at `layers/auth/` and provides:
- Auth pages (signin, signup, forgot-password, reset-password, logout, profile, 403)
- `useAuth` composable
- Global auth middleware
- Auth plugins (server + client)

---

## Configuration

### Server-Side Setup

**File:** `server/utils/auth.ts`

```typescript
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { admin, openAPI } from 'better-auth/plugins'

export const createBetterAuth = () => betterAuth({
  baseURL: runtimeConfig.public.baseURL,
  trustedOrigins: ['http://localhost:3000', runtimeConfig.public.baseURL],
  secret: runtimeConfig.betterAuthSecret,
  
  // Database adapter
  database: drizzleAdapter(getDB(), {
    provider: 'pg',
    schema
  }),
  
  // UUID v7 for ID generation
  advanced: {
    database: {
      generateId: () => uuidv7()
    }
  },
  
  // Secondary storage for sessions
  secondaryStorage: cacheClient,
  
  // Email/password configuration
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => { /* Resend email */ }
  },
  
  // Email verification
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => { /* Resend email */ }
  },
  
  // Social providers
  socialProviders: {
    github: {
      clientId: runtimeConfig.githubClientId,
      clientSecret: runtimeConfig.githubClientSecret
    },
    google: {
      clientId: runtimeConfig.googleClientId,
      clientSecret: runtimeConfig.googleClientSecret
    }
  },
  
  // Account linking
  account: {
    accountLinking: { enabled: true }
  },
  
  // Plugins
  plugins: [
    admin(),        // Admin user management
    setupStripe(),  // Stripe integration
    setupPolar()    // Polar integration
  ]
})
```

### Environment Variables

```env
NUXT_BETTER_AUTH_SECRET=your-secret-key
NUXT_GH_CLIENT_ID=github-client-id
NUXT_GH_CLIENT_SECRET=github-client-secret
NUXT_GOOGLE_CLIENT_ID=google-client-id
NUXT_GOOGLE_CLIENT_SECRET=google-client-secret
NUXT_RESEND_API_KEY=resend-api-key
```

---

## Authentication Methods

### Email/Password

```typescript
// Sign up
await client.signUp.email({
  email: 'user@example.com',
  password: 'securepassword',
  name: 'John Doe'
})

// Sign in
await client.signIn.email({
  email: 'user@example.com',
  password: 'securepassword'
})
```

**Email Verification:** Required by default. Users receive a verification email on signup.

**Password Reset Flow:**
1. User visits `/forgot-password` and enters email
2. `forgetPassword()` sends reset email via Resend
3. User clicks link → `/reset-password?token=xxx`
4. `resetPassword()` sets new password

```typescript
await client.forgetPassword({ email: 'user@example.com' })
await client.resetPassword({ token, newPassword })
```

### Social Authentication

**GitHub:**
```typescript
await client.signIn.social({ provider: 'github' })
```

**Google:**
```typescript
await client.signIn.social({ provider: 'google' })
```

### Account Linking

When `accountLinking.enabled: true`, accounts with matching verified emails are automatically linked. Users can sign in via email OR social provider.

---

## Session Management

### Getting the Session (Server-Side)

**File:** `server/utils/auth.ts`

```typescript
export const getAuthSession = async (event: H3Event) => {
  const headers = event.headers
  const serverAuth = useServerAuth()
  const session = await serverAuth.api.getSession({ headers })
  return session
}

export const requireAuth = async (event: H3Event) => {
  const session = await getAuthSession(event)
  if (!session || !session.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  event.context.user = session.user
  return session.user as User
}
```

### Session Storage

Sessions are stored in two places:
1. **Primary:** PostgreSQL (via Drizzle)
2. **Secondary:** Redis (for fast lookups)

One-time values (password-reset tokens, the half-finished two-step sign-in, trusted devices) are kept in Postgres's `verification` table (`verification.storeInDatabase: true`). Without it Better-Auth keeps them only in `secondaryStorage` and uses them up with `getAndDelete()`, which our cache client lacks (#269).

### Two-step sign-in (#48, D61)

Better-Auth's `twoFactor` plugin, TOTP only, issuer = the app name, ten backup codes.

| Step | Call | Notes |
| --- | --- | --- |
| Turn on | `client.twoFactor.enable({ password })` | Returns `totpURI` and `backupCodes`; nothing changes until a code is confirmed |
| Confirm | `client.twoFactor.verifyTotp({ code })` | Sets `user.two_factor_enabled` |
| Sign in | `signIn.email()` returns `{ twoFactorRedirect: true }` and no session | The sign-in page sends the person to `/signin/two-factor` |
| Finish sign-in | `verifyTotp({ code, trustDevice })` or `verifyBackupCode({ code, trustDevice })` | Uses the short-lived `better-auth.two_factor` cookie |
| Backup codes, turn off | `generateBackupCodes({ password })`, `disable({ password })` | |

Screens: `layers/auth/app/pages/signin/two-factor.vue`, `layers/settings/app/components/settings/TwoFactorCard.vue` (QR drawn with `uqr`, no network). Money routes call `requireMoneyAdmin()`, which reads `two_factor_enabled` from the database rather than the session. Google sign-in doesn't ask for a code.

---

## Authorization & Middleware

### Global Auth Middleware

**File:** `layers/auth/app/middleware/auth.global.ts`

```typescript
export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, user, fetchSession } = useAuth()
  const config = useRuntimeConfig()
  
  // Fetch session if not available
  if (!loggedIn.value) {
    await fetchSession()
  }
  
  // Check route meta auth requirements
  const authMeta = to.meta?.auth
  
  // Redirect to signin if auth required but not logged in
  if (authMeta !== false && !loggedIn.value) {
    return navigateTo(config.public.auth.redirectGuestTo)
  }
  
  // Redirect to 403 if role required but not matched
  if (authMeta?.role && user.value?.role !== authMeta.role) {
    return navigateTo('/403')
  }
})
```

### Route Meta Options

```typescript
definePageMeta({
  auth: false           // Public page, no auth required (skips both auth + subscription middleware)
})

definePageMeta({
  auth: { only: 'guest' }  // Only for non-authenticated users (signin/signup)
})

definePageMeta({
  auth: { role: 'admin' }  // Requires admin role
})
```

> **Important:** Setting `auth: false` must be respected by **all** global route middlewares, not just `auth.global.ts`. The `subscription.global.ts` middleware independently checks `to.meta?.auth === false` before running its subscription validation. See [Middleware](./06-middleware.md#route-middleware-client-side).

---

## Frontend Integration

### Auth Composable

**File:** `layers/auth/app/composables/useAuth.ts`

```typescript
export function useAuth() {
  const client = createAuthClient({
    baseURL: url.origin,
    plugins: [
      inferAdditionalFields({ user: { polarCustomerId: { type: 'string' } } }),
      adminClient(),
      polarClient(),
      stripeClient({ subscription: true })
    ]
  })
  
  const session = useState<Session | null>('auth:session', () => null)
  const user = useState<User | null>('auth:user', () => null)
  
  return {
    session,
    user,
    loggedIn: computed(() => !!session.value),
    signIn: client.signIn,
    signUp: client.signUp,
    forgetPassword: client.forgetPassword,
    resetPassword: client.resetPassword,
    signOut: async ({ redirectTo }) => { /* ... */ },
    fetchSession,
    client
  }
}
```

### Auth Plugins

**Server-side fetch:** `app/plugins/auth.server.ts`
```typescript
export default defineNuxtPlugin({
  async setup(nuxtApp) {
    if (nuxtApp.payload.serverRendered && !nuxtApp.payload.prerenderedAt) {
      await useAuth().fetchSession()
    }
  }
})
```

**Client-side fetch:** `app/plugins/auth.client.ts`
```typescript
export default defineNuxtPlugin(async (nuxtApp) => {
  if (!nuxtApp.payload.serverRendered) {
    await useAuth().fetchSession()
  }
})
```

### Usage in Components

```vue
<script setup lang="ts">
const { user, loggedIn, signOut } = useAuth()
</script>

<template>
  <div v-if="loggedIn">
    <p>Welcome, {{ user?.name }}</p>
    <button @click="signOut({ redirectTo: '/signin' })">Sign Out</button>
  </div>
</template>
```

---

## Audit Logging

All authentication events are logged to the `audit_log` table via hooks in `server/utils/auth.ts`:

```typescript
hooks: {
  after: createAuthMiddleware(async (ctx) => {
    await logAuditEvent({
      userId: ctx.context.session?.user.id,
      category: 'auth',
      action: ctx.path,  // e.g., '/sign-in/email', '/sign-up/email'
      targetType: 'user',
      targetId: userId,
      ipAddress: ctx.getHeader('x-senchi-client-ip'),  // set by server/middleware/0.client-ip.ts (D172)
      userAgent: ctx.getHeader('user-agent'),
      status: 'success'  // or 'failure'
    })
  })
}
```

**Logged Events:**
- Sign in (email, social)
- Sign up
- Password reset request
- Password reset completion
- Email verification
- Social provider callbacks

---

## Auth Layer Pages

| Page | Path | Auth Required | Purpose |
|------|------|---------------|---------|
| Sign In | `/signin` | Guest only | Email/password and social login |
| Sign Up | `/signup` | Guest only | New user registration |
| Forgot Password | `/forgot-password` | No | Request password reset email |
| Reset Password | `/reset-password` | No | Set new password with token |
| Logout | `/logout` | Yes | Sign out and redirect |
| Profile | `/:tenant_slug/profile` | Yes | User profile with session info |
| 403 Forbidden | `/403` | No | Access denied page |
| Accept Invitation | `/accept-invitation/[id]` | No | Accept/decline org membership invite |

> **Note:** The `Accept Invitation` page uses `definePageMeta({ auth: false, layout: false })` and is listed in `publicPages` in `runtimeConfig`. Both `auth.global.ts` and `subscription.global.ts` must be configured to allow it — see [Invitation System](./14-invitation-system.md#middleware--public-route-handling) for details on the root cause and fix.

---

## Key Files

| File | Purpose |
|------|---------|
| `server/utils/auth.ts` | Better Auth configuration |
| `server/api/auth/[...all].ts` | Auth API catch-all handler |
| `server/database/schema/auth.ts` | User, account, session schemas |
| `layers/auth/app/composables/useAuth.ts` | Frontend auth composable |
| `layers/auth/app/middleware/auth.global.ts` | Route protection middleware |
| `app/plugins/auth.client.ts` | Client-side session fetch |
| `app/plugins/auth.server.ts` | Server-side session fetch |

---

## Related Documentation

- [Accounts & Identity](./01a-accounts.md) - User vs Account model
- [Authorization](./01b-authorization.md) - RLS and database access control
- [Architecture Overview](./00-architecture-overview.md)
- [Database](./02-database.md) - Schema details
- [Payments](./03-billing.md) - Stripe/Polar integration
- [Invitation System](./14-invitation-system.md) - Org member invitations, email delivery, smart auth redirect
- [Middleware](./06-middleware.md) - Route middleware, public page configuration

---

## External Resources

- [Better Auth Documentation](https://www.better-auth.com/)
- [Drizzle ORM](https://orm.drizzle.team/)
