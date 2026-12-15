# Architecture Overview

This document provides a high-level overview of the nuxt-layers-starter architecture, explaining how Nuxt layers interact to form a modular SaaS application.

## Table of Contents

- [Tech Stack](#tech-stack)
- [Layer Architecture](#layer-architecture)
- [Project Structure](#project-structure)
- [Data Flow](#data-flow)
- [Key Design Patterns](#key-design-patterns)

---

## Tech Stack

| Layer | Technology | Purpose |
|-------|------------|---------|
| **Frontend** | Nuxt 4 / Vue 3 | SSR/SPA framework |
| **UI** | Nuxt UI v3 | Component library |
| **Backend** | Nitro (H3) | Server engine |
| **Database** | PostgreSQL | Primary data store |
| **ORM** | Drizzle ORM | Type-safe database access |
| **Authentication** | Better Auth | Auth framework with plugins |
| **Payments** | Stripe / Polar | Subscription management |
| **Caching** | Redis | Session & rate limiting |
| **Email** | Resend | Transactional emails |
| **Deployment** | Node.js / Edge | Flexible deployment targets |

---

## Layer Architecture

### Layer Structure

```
layers/
├── shared/              # Foundation: utils, types, zod, AdminTable
├── auth/                # Authentication: signin, signup, password reset, profile, permissions
├── shell/               # Workspace chrome: layout, sidebar, theme, navigation
├── dashboard/           # Dashboard home page + analytics components
├── inbox/               # Inbox feature
├── customers/           # Customers feature  
├── settings/            # Settings pages (profile)
├── system-maintenance/  # System admin: audit logs, db stats, users, subscriptions, migration
├── billing/             # Subscriptions, payments, pricing, plan features/limits
└── files/               # (Future) File upload, storage management
```

### Layer Dependency Graph

```
shared ← auth
       ← shell ← dashboard
               ← inbox
               ← customers
               ← settings
               ← system-maintenance
       ← billing
       ← files

app root → orchestrates all layers
```

### Layer Details

| Layer | Purpose | Dependencies | URL Pattern |
|-------|---------|--------------|-------------|
| `shared` | Base utils, types, zod, AdminTable | None | N/A |
| `auth` | Authentication flows | shared | `/signin`, `/signup`, `/forgot-password`, `/reset-password`, `/logout` |
| `shell` | Workspace layout, sidebar, theme | shared | Provides layout for `/:tenant_slug/*` |
| `dashboard` | Home/analytics page | shell, shared | `/:tenant_slug` |
| `inbox` | Inbox feature | shell, shared | `/:tenant_slug/inbox` |
| `customers` | Customers feature | shell, shared | `/:tenant_slug/customers` |
| `settings` | Settings + profile | shell, shared | `/:tenant_slug/settings/*`, `/:tenant_slug/profile` |
| `billing` | Subscriptions, payments, plan permissions | shared | `/:tenant_slug/billing/*`, `/upgrade` |
| `system-maintenance` | System admin pages | shell, shared | `/:tenant_slug/system/*` |

---

## Project Structure

```
nuxt-layers-starter/
├── app/                          # Root app (orchestrator)
│   ├── pages/                    # Root pages (index, etc.)
│   ├── plugins/                  # Auth plugins
│   └── assets/css/               # Global CSS
│
├── layers/
│   ├── shared/                   # Foundation layer
│   │   └── app/utils/            # Zod, types
│   │
│   ├── auth/                     # Auth feature layer
│   │   ├── app/
│   │   │   ├── composables/      # useAuth
│   │   │   ├── middleware/       # auth.global.ts
│   │   │   └── pages/            # signin, signup, etc.
│   │   └── nuxt.config.ts
│   │
│   ├── shell/                    # Workspace chrome layer
│   │   ├── app/
│   │   │   ├── layouts/          # admin.vue
│   │   │   ├── components/       # TeamsMenu, UserMenu, etc.
│   │   │   ├── composables/      # useDashboard
│   │   │   └── pages/            # [tenant_slug].vue wrapper
│   │   ├── types/                # Shared types for features
│   │   └── nuxt.config.ts
│   │
│   └── [feature layers]/         # dashboard, inbox, customers, settings
│       ├── app/pages/[tenant_slug]/
│       └── nuxt.config.ts
│
├── server/                       # Backend (Nitro)
│   ├── api/                      # API endpoints
│   │   └── auth/[...all].ts      # Better Auth handler
│   ├── database/
│   │   └── schema/               # Drizzle ORM schemas
│   ├── middleware/               # Request middleware
│   └── utils/                    # Server utilities
│       ├── auth.ts               # Better Auth configuration
│       ├── auditLogger.ts        # Audit logging
│       ├── db.ts                 # Database connection
│       ├── drivers.ts            # Redis, Resend, PostgreSQL
│       ├── stripe.ts             # Stripe integration
│       └── polar.ts              # Polar integration
│
├── shared/                       # Shared code (frontend + backend)
│   └── utils/types.ts            # Shared TypeScript types
│
└── nuxt.config.ts                # Root config - extends all layers
```

---

## Data Flow

### Authentication Flow

```
User → /signin → useAuth().signIn() → /api/auth/[...all] 
  → Better Auth → PostgreSQL (user, session, account tables)
  → Session cookie set → Redirect to /:tenant_slug
```

### Tenant-Based Routing

```
User → /:tenant_slug/inbox
  → [tenant_slug].vue (shell layout wrapper)
  → admin.vue layout (sidebar, header)
  → inbox.vue page (feature content)
```

### Feature Layer Data Flow

```
Feature page → useAuth() for user data
             → $fetch('/api/...') for feature data
             → Server API → Drizzle ORM → PostgreSQL
```

---

## Key Design Patterns

### 1. Layer Composition Pattern

The root `nuxt.config.ts` orchestrates which layers are active:

```typescript
export default defineNuxtConfig({
  extends: [
    './layers/auth',
    './layers/shell',
    './layers/dashboard',
    './layers/inbox',
    './layers/customers',
    './layers/settings'
  ]
})
```

### 2. Shell + Feature Pattern

**Shell Layer** provides:
- Workspace layout (`admin.vue`)
- Sidebar navigation
- Theme/color customization
- `useDashboard` composable
- Types used by features

**Feature Layers** provide:
- Pages under `pages/[tenant_slug]/`
- Feature-specific components
- Extend shell (which extends shared)

### 3. Plugin Architecture (Better Auth)

```typescript
betterAuth({
  plugins: [
    admin(),           // Admin user management
    setupStripe(),     // Stripe subscriptions
    setupPolar()       // Polar subscriptions
  ]
})
```

### 4. Composable Pattern (Frontend)

```typescript
const { user, signIn, signOut, fetchSession } = useAuth()
const { isNotificationsSlideoverOpen } = useDashboard()
```

---

## Related Documentation

- [Authentication](./01-authentication.md) - Auth system details
- [Accounts & Identity](./01a-accounts.md) - User vs Account model
- [Database](./02-database.md) - Schema and ORM usage
- [Payments](./03-billing.md) - Stripe and Polar integration
- [Audit Logging](./04-audit-logging.md) - Event logging system
- [Admin API](./05-admin-api.md) - Admin endpoints and AdminTable
- [Middleware](./06-middleware.md) - Request processing chain
- [Caching](./07-caching-and-drivers.md) - Redis/KV caching and drivers
- [Configuration](./08-configuration.md) - Environment and runtime config
- [Project Overview](./09-project-overview.md) - Full project guide
- [File Management](./10-file-management.md) - File upload and storage
- [Database Workflow](./11-database-workflow.md) - Migrations and local setup
- [Layers](./layers.md) - Layer architecture in detail
