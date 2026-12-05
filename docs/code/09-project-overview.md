# LayersStarter Project Overview

This document provides a comprehensive overview of the LayersStarter project, its architecture, and key features.

---

## Introduction

LayersStarter is a Nuxt.js full-stack SaaS starter kit built with a **modular monolith architecture** using Nuxt Layers. It provides a production-ready foundation with authentication, payments, i18n, admin tools, and comprehensive developer experience tooling.

### Key Features

- **Nuxt 4** / Vue 3 / TypeScript
- **Modular Layer Architecture** - Clean separation of concerns
- **Better Auth** - Email/password + OAuth with sessions
- **PostgreSQL + Drizzle ORM** - Type-safe database access
- **Stripe / Polar Integration** - Subscription management
- **Resend Emails** - Transactional email delivery
- **System Maintenance** - Admin dashboard with AdminTable
- **i18n** - vue-i18n in the back office only, English only for now (D58, `docs/code/32-i18n.md`)
- **TailwindCSS + Nuxt UI v3** - Modern UI components
- **ESLint + TypeScript DX** - Developer tooling

---

## Quick Start

### 1. Clone Repository

```bash
git clone https://github.com/your-org/nuxt-layers-starter.git
cd nuxt-layers-starter
```

### 2. Use Node.js v22 LTS

```bash
nvm use
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Environment Variables

```bash
cp .env.example .env
```

Fill in values for `NUXT_DATABASE_URL`, `NUXT_REDIS_URL`, `NUXT_RESEND_API_KEY`, `NUXT_BETTER_AUTH_SECRET`, payment provider keys, etc.

### 5. Generate and Apply Migrations

```bash
npm run db:generate
npm run db:migrate
```

### 6. Start Development Server

```bash
npm run dev
```

App runs at http://localhost:3000

---

## Project Structure

```
nuxt-layers-starter/
├── app/                          # Root app (orchestrator)
│   ├── pages/                    # Root pages (index, etc.)
│   ├── plugins/                  # Auth plugins
│   └── assets/css/               # Global CSS
│
├── layers/                       # Modular feature layers
│   ├── shared/                   # Foundation: utils, types, AdminTable
│   ├── auth/                     # Authentication flows
│   ├── shell/                    # Workspace chrome: layout, sidebar
│   ├── dashboard/                # Dashboard home page
│   ├── inbox/                    # Inbox feature
│   ├── customers/                # Customers feature
│   ├── settings/                 # Settings pages
│   └── system-maintenance/       # Admin: audit logs, users, subscriptions
│
├── server/                       # Backend (Nitro)
│   ├── api/                      # API endpoints
│   ├── database/schema/          # Drizzle ORM schemas
│   ├── middleware/               # Request middleware
│   └── utils/                    # Server utilities
│
├── docs/                         # Documentation
│   └── code/                     # Technical documentation
│
└── nuxt.config.ts                # Root config - extends all layers
```

---

## Layer Architecture

### Layer Dependency Graph

```
shared ← auth
       ← shell ← dashboard
               ← inbox
               ← customers
               ← settings
               ← system-maintenance
       ← billing (future)
       ← files (future)

app root → orchestrates all layers
```

### Layer Details

| Layer | Purpose | URL Pattern |
|-------|---------|-------------|
| `shared` | Base utils, types, AdminTable | N/A |
| `auth` | Authentication flows | `/signin`, `/signup`, `/forgot-password` |
| `shell` | Workspace layout, sidebar | Provides layout for `/:tenant_slug/*` |
| `dashboard` | Home/analytics page | `/:tenant_slug` |
| `inbox` | Inbox feature | `/:tenant_slug/inbox` |
| `customers` | Customers feature | `/:tenant_slug/customers` |
| `settings` | Settings pages | `/:tenant_slug/settings/*` |
| `system-maintenance` | System admin | `/:tenant_slug/system/*` |

---

## Core Concepts

### Nuxt as Full-Stack Framework

- **Unified codebase** - Frontend + backend in one project
- **Nitro server engine** - API and server middleware
- **Flexible deployment** - Node.js or Cloudflare Workers
- **Rich ecosystem** - @nuxtjs/i18n, @nuxtjs/seo, Better Auth

### Authentication (Better Auth)

- **Core config** in `server/utils/auth.ts`
- **Database adapter** using Drizzle ORM
- **Email/password** with verification and reset flows
- **OAuth providers** - GitHub, Google
- **Hooks** for audit logging
- **Plugins** - Admin and Stripe integration

### Internationalization (i18n)

- **vue-i18n, back office only** (D58): installed by `BackofficeShell`; guest pages carry no translation code. `@nuxtjs/i18n` was removed
- **Component translations** via `<i18n>` blocks; shared text in `i18n/locales/en.json`
- **No language prefixes**: `useLocalePath()` returns the path unchanged
- **Currently supported:** English (D53); languages return with #130. See `docs/code/32-i18n.md`

### Database

- **PostgreSQL** with Drizzle ORM
- **Type-safe** schema definitions
- **Migration system** via drizzle-kit
- **Schema location:** `server/database/schema/`

---

## Key Patterns

### Shell + Feature Layer Pattern

**Shell Layer** provides:
- Workspace layout (`admin.vue`)
- Sidebar navigation
- Theme/color customization
- `useDashboard` composable

**Feature Layers** provide:
- Pages under `pages/[tenant_slug]/`
- Feature-specific components
- Extend shell (which extends shared)

### AdminTable Component

Reusable data table for admin pages:
- Dynamic filtering (input, checkbox, tabs, daterange)
- Sorting with URL sync
- Pagination
- Column visibility toggle

**Location:** `layers/shared/app/components/AdminTable/`

### Co-located i18n

Each page/component can have its own `i18n.json`:

```
layers/system-maintenance/app/pages/[tenant_slug]/system/
├── index.vue
├── users.vue
├── subscriptions.vue
├── migration.vue
└── i18n.json
```

---

## Development

### Recommended Editor

Visual Studio Code with:
- Volar (Vue language support)
- Tailwind IntelliSense
- ESLint
- Vitest

### Scripts

```bash
npm run dev          # Start development server
npm run build        # Build for production
npm run lint         # Run ESLint
npm run db:generate  # Generate migrations
npm run db:migrate   # Apply migrations
npm run db:studio    # Open Drizzle Studio
```

---

## Deployment

### Node.js Server

```env
NUXT_NITRO_PRESET=node-server
NUXT_DATABASE_URL=postgresql://...
NUXT_REDIS_URL=redis://...
```

### Cloudflare Pages

```env
NUXT_NITRO_PRESET=cloudflare-pages
NUXT_CF_HYPERDRIVE_ID=...
```

---

## Documentation Index

| Document | Description |
|----------|-------------|
| [Architecture Overview](./00-architecture-overview.md) | High-level architecture |
| [Authentication](./01-authentication.md) | Auth system details |
| [Accounts & Identity](./01a-accounts.md) | User vs Account model |
| [Database](./02-database.md) | Schema and ORM usage |
| [Payments](./03-billing.md) | Stripe and Polar integration |
| [Audit Logging](./04-audit-logging.md) | Event logging system |
| [Admin API](./05-admin-api.md) | Admin endpoints |
| [Middleware](./06-middleware.md) | Request processing |
| [Caching](./07-caching-and-drivers.md) | Redis/KV caching |
| [Configuration](./08-configuration.md) | Environment setup |
| [Layers](./layers.md) | Layer architecture guide |

---

## Links

- **GitHub:** https://github.com/your-org/nuxt-layers-starter
- **Based on:** [NuxSaaS](https://docs.nuxsaas.com/)
- **Nuxt Documentation:** https://nuxt.com/docs
- **Better Auth:** https://www.better-auth.com/
