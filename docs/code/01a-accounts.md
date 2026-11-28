# Accounts & Identity

This document explains the relationship between Users and Accounts in the Better Auth system, covering account linking, authentication providers, and identity management.

## Table of Contents

- [Overview](#overview)
- [Data Model](#data-model)
- [Account vs User](#account-vs-user)
- [Authentication Providers](#authentication-providers)
- [Account Linking](#account-linking)
- [Database Schema](#database-schema)
- [Common Scenarios](#common-scenarios)
- [Key Files](#key-files)

---

## Overview

The authentication system separates **identity** (who you are) from **authentication** (how you prove it):

- **User** - Core identity with profile, role, and payment integrations
- **Account** - An authentication method linked to a user

This separation enables:
- Multiple sign-in methods per user
- Easy addition of new OAuth providers
- Secure token storage per provider
- Account linking across providers

---

## Data Model

```
┌─────────────────────────────────────────────────────────────┐
│                          USER                               │
│  (Core identity - profile, role, email, payment IDs)        │
├─────────────────────────────────────────────────────────────┤
│  id          │ UUID primary key                             │
│  name        │ Display name                                 │
│  email       │ Contact email (not used for auth)            │
│  role        │ 'admin' or null                              │
│  stripeCustomerId  │ Stripe integration                     │
│  polarCustomerId   │ Polar integration                      │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ 1:N relationship
                              │ (one user can have many accounts)
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                     ACCOUNT (credential)                    │
├─────────────────────────────────────────────────────────────┤
│  providerId  │ 'credential'                                 │
│  accountId   │ user@example.com                             │
│  password    │ bcrypt hashed password                       │
│  userId      │ FK → user.id                                 │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                     ACCOUNT (google)                        │
├─────────────────────────────────────────────────────────────┤
│  providerId  │ 'google'                                     │
│  accountId   │ google-oauth-user-id-12345                   │
│  accessToken │ OAuth access token                           │
│  refreshToken│ OAuth refresh token                          │
│  userId      │ FK → user.id (same user!)                    │
└─────────────────────────────────────────────────────────────┘
```

---

## Account vs User

### User Table

The `user` table stores **identity and profile** information:

| Field | Type | Purpose |
|-------|------|---------|
| `id` | UUID | Primary key, used across the system |
| `name` | text | Display name |
| `email` | text | Contact email (unique, but not used for auth lookup) |
| `emailVerified` | boolean | Whether email has been verified |
| `image` | text | Profile picture URL |
| `role` | text | Authorization role (`admin` or null) |
| `banned` | boolean | Whether user is banned |
| `banReason` | text | Reason for ban |
| `banExpires` | timestamp | When ban expires (null = permanent) |
| `stripeCustomerId` | text | Stripe customer ID for payments |
| `polarCustomerId` | text | Polar customer ID for payments |
| `createdAt` | timestamp | When user was created |
| `updatedAt` | timestamp | Last profile update |

### Subscription Relationship

Each user has a subscription record that tracks their plan:

```
┌─────────────────────────────────────────────────────────────┐
│                          USER                               │
│  (Core identity - profile, role, email, payment IDs)        │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ 1:1 relationship
                              │ (one user has one subscription)
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                     SUBSCRIPTION                            │
├─────────────────────────────────────────────────────────────┤
│  plan          │ 'free', 'pro-monthly', 'pro-yearly'        │
│  referenceId   │ user.id (links to user)                    │
│  status        │ 'active', 'trialing', 'canceled', etc.     │
│  periodStart   │ Subscription start date                    │
│  periodEnd     │ Subscription end date (null for free)      │
└─────────────────────────────────────────────────────────────┘
```

**Subscription is created automatically** when a user signs up via `databaseHooks.user.create.after` in `server/utils/auth.ts`. The default plan is determined by the `DEFAULT_SIGNUP_PLAN` environment variable (defaults to `'free'`).

### Account Table

The `account` table stores **authentication credentials** per provider:

| Field | Type | Purpose |
|-------|------|---------|
| `id` | UUID | Primary key |
| `userId` | UUID | FK → user.id (cascade delete) |
| `providerId` | text | Provider name: `credential`, `google`, `github` |
| `accountId` | text | User's ID on that provider |
| `password` | text | Hashed password (credential provider only) |
| `accessToken` | text | OAuth access token |
| `refreshToken` | text | OAuth refresh token |
| `idToken` | text | OAuth ID token (OIDC) |
| `accessTokenExpiresAt` | timestamp | Token expiration |
| `refreshTokenExpiresAt` | timestamp | Refresh token expiration |
| `scope` | text | OAuth scopes granted |
| `createdAt` | timestamp | When account was linked |
| `updatedAt` | timestamp | Last token refresh |

### Key Difference

| Aspect | User | Account |
|--------|------|---------|
| **Cardinality** | One per person | Many per user |
| **Contains** | Profile, role, payment IDs | Auth credentials, tokens |
| **Used for** | Identity, authorization | Authentication |
| **Email field** | Contact/display | Provider lookup (accountId) |

---

## Authentication Providers

### Credential Provider (Email/Password)

```typescript
// Account record for email/password auth
{
  providerId: 'credential',
  accountId: 'user@example.com',  // Email used as identifier
  password: '$2b$10$...',         // bcrypt hashed
  userId: 'uuid-of-user'
}
```

**Flow:**
1. User submits email + password
2. Better Auth looks up account by `providerId: 'credential'` + `accountId: email`
3. Compares password hash
4. Creates session for the linked `userId`

### Google OAuth Provider

```typescript
// Account record for Google auth
{
  providerId: 'google',
  accountId: '123456789',         // Google's user ID
  accessToken: 'ya29.a0AfH6...',
  refreshToken: '1//0eXyz...',
  accessTokenExpiresAt: '2024-01-15T12:00:00Z',
  userId: 'uuid-of-user'
}
```

### GitHub OAuth Provider

```typescript
// Account record for GitHub auth
{
  providerId: 'github',
  accountId: '12345678',          // GitHub's user ID
  accessToken: 'gho_xxxx...',
  userId: 'uuid-of-user'
}
```

---

## Account Linking

Account linking allows a user to sign in via multiple methods.

### Configuration

```typescript
// server/utils/auth.ts
account: {
  accountLinking: {
    enabled: true
  }
}
```

### How It Works

**Scenario:** User signed up with email, later wants to add Google sign-in.

1. User is signed in (via email/password)
2. User initiates "Link Google Account" from profile page
3. Completes Google OAuth flow
4. Better Auth creates new account record pointing to same user
5. User can now sign in via email OR Google

### Automatic Linking by Email

When `accountLinking.enabled: true`, Better Auth can automatically link accounts if:
- User signs in with Google
- Google email matches existing user's email
- Existing user verified their email

### Listing Connected Accounts

The profile page shows connected accounts:

```typescript
const { client } = useAuth()
const { data: accounts } = await useAsyncData('/accounts', () => client.listAccounts())

function hasProvider(provider: string) {
  return accounts.value?.data?.some(account => account.providerId === provider)
}
```

---

## Database Schema

### User Table

```typescript
// server/database/schema/auth.ts
export const user = pgTable('user', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  role: text('role'),
  banned: boolean('banned').default(false),
  banReason: text('ban_reason'),
  banExpires: timestamp('ban_expires'),
  stripeCustomerId: text('stripe_customer_id'),
  polarCustomerId: text('polar_customer_id')
})
```

### Account Table

```typescript
export const account = pgTable('account', {
  id: uuid('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: uuid('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').$onUpdate(() => new Date()).notNull()
})
```

### Cascade Delete

When a user is deleted, all their accounts are automatically deleted:

```typescript
.references(() => user.id, { onDelete: 'cascade' })
```

---

## Common Scenarios

### Scenario 1: New User Signs Up with Email

```sql
-- Creates user
INSERT INTO user (id, name, email, email_verified)
VALUES ('uuid-1', 'John Doe', 'john@example.com', false);

-- Creates credential account
INSERT INTO account (id, user_id, provider_id, account_id, password)
VALUES ('uuid-2', 'uuid-1', 'credential', 'john@example.com', '$2b$10$...');
```

### Scenario 2: Existing User Adds Google

```sql
-- User already exists from email signup
-- User completes Google OAuth, creates additional account
INSERT INTO account (id, user_id, provider_id, account_id, access_token)
VALUES ('uuid-3', 'uuid-1', 'google', 'google-id-123', 'ya29.xxx');

-- Now user has 2 accounts, both pointing to same user_id
```

### Scenario 3: List User's Linked Accounts

```sql
SELECT provider_id, account_id, created_at
FROM account
WHERE user_id = 'uuid-1';

-- Result:
-- provider_id | account_id        | created_at
-- credential  | john@example.com  | 2024-01-01
-- google      | google-id-123     | 2024-01-15
```

---

## Key Files

| File | Purpose |
|------|---------|
| `server/database/schema/auth.ts` | User and Account table definitions |
| `server/utils/auth.ts` | Better Auth configuration with account linking |
| `server/api/auth/[...all].ts` | Auth API handler |
| `layers/settings/app/pages/[tenant_slug]/profile/index.vue` | Profile page with connected accounts |

---

## Related Documentation

- [Authentication](./01-authentication.md) - Sign-in flows, sessions, middleware
- [Database](./02-database.md) - Schema overview

---

## External Resources

- [Better Auth - Account Linking](https://www.better-auth.com/docs/concepts/users-accounts)
- [Better Auth - Social Providers](https://www.better-auth.com/docs/authentication/social)
