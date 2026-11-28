# NuxSaaS Layers Rebuild Plan

> **Reference Code**: `docs/reference_code`
> **Dashboard Template**: `docs/nuxtui_dashboard_code`
> **New Project**: `D:\CODE\SaaS\nuxt-layers-starter`
> **Started**: December 15, 2025

---

## Architecture Overview (Updated Dec 16)

```
nuxt-layers-starter/
├── app/                     ← ROOT ORCHESTRATOR
│   ├── pages/index.vue      ← Landing page (public)
│   └── app.vue              ← Root app, extends all layers
│
├── layers/
│   ├── shared/              ← Base utils, types, common components
│   ├── shell/               ← Workspace chrome (layout, sidebar, theme)
│   ├── auth/                ← Authentication (signin, signup, forgot-password)
│   ├── dashboard/           ← Home/Analytics feature
│   ├── inbox/               ← Inbox feature (demo)
│   ├── customers/           ← Customers feature (demo)
│   ├── settings/            ← Workspace settings feature
│   ├── billing/             ← Pricing, subscriptions (future)
│   └── files/               ← File management (future)
│
├── server/                  ← Database, auth, APIs (stays in root)
└── nuxt.config.ts           ← Orchestrates all layers
```

### Layer Dependencies

```
shared ← shell ← dashboard
              ← inbox
              ← customers
              ← settings
              ← billing (future)
              ← files (future)
       ← auth (independent, uses shared only)
```

- `shared`: No dependencies (base layer)
- `shell`: Depends on shared (provides workspace layout)
- `auth`: Depends on shared (standalone auth pages)
- `dashboard/inbox/customers/settings`: Depend on shell, shared (use shell layout)
- `billing/files`: Future layers, depend on shell, shared

### URL Structure (Multi-tenant SaaS)

```
/                           → Landing page (public)
/signin                     → Auth layer (public)
/signup                     → Auth layer (public)
/forgot-password            → Auth layer (public)
/:tenant_slug/              → Dashboard home (protected)
/:tenant_slug/inbox         → Inbox feature (protected)
/:tenant_slug/customers     → Customers feature (protected)
/:tenant_slug/settings/*    → Settings feature (protected)
```

> **Note**: `tenant_slug` is a placeholder for now. Multi-tenancy via better-auth organizations will be implemented later.

---

## Phase 0: Project Setup
**Status**: ✅ Completed

### What We Have
- Nuxt UI Dashboard template with full admin UI
- i18n implemented (EN, FR, ES) with language switcher
- Layer scaffolding (admin, auth, billing, files, shared)
- Tailwind CSS v4 with `@source` directive for layers

### Completed Tasks
- [x] 0.1 Clone Nuxt UI Dashboard template
- [x] 0.2 Implement i18n with language switcher in UserMenu
- [x] 0.3 Fix Tailwind CSS v4 layer scanning (`@source` directive)
- [x] 0.4 Verify base dashboard works
- [x] 0.5 Commit: "chore: initial dashboard setup with i18n"

---

## Phase 1: Layer Scaffolding
**Status**: ✅ Completed

### What We Have
- All layer directories created
- Admin layer has full dashboard UI from Nuxt UI template
- Root nuxt.config.ts extends admin layer

### Completed Tasks
- [x] 1.1 Create layer directories structure
- [x] 1.2 Create nuxt.config.ts for each layer
- [x] 1.3 Update root nuxt.config.ts with extends
- [x] 1.4 Verify layers are loading
- [x] 1.5 Commit: "feat(layers): add layer scaffolding"

---

## Phase 2: Shared Layer
**Status**: ✅ Completed

### Files Copied
- `shared/utils/format.ts` → `layers/shared/shared/utils/format.ts`
- `app/utils/date.ts` → `layers/shared/app/utils/date.ts`
- `app/utils/types.ts` → `layers/shared/app/utils/types.ts`
- `app/utils/zod.ts` → `layers/shared/app/utils/zod.ts`

### Completed Tasks
- [x] 2.1 Copy shared utility files
- [x] 2.2 Verify shared utilities are auto-imported
- [x] 2.3 Types available globally via Nuxt auto-imports

---

## Phase 3: Database & Server Foundation
**Status**: ✅ Completed

### Files Copied
- `server/database/drizzle.config.ts`
- `server/database/schema/index.ts`
- `server/database/schema/auditLog.ts`
- `server/database/schema/auth.ts`
- `server/utils/db.ts`
- `server/utils/drivers.ts` (with Redis + Resend)
- `server/utils/runtimeConfig.ts`
- `server/utils/auditLogger.ts`
- `server/api/auth/[...all].ts`

### Completed Tasks
- [x] 3.1 Copy Drizzle config to root `server/database/`
- [x] 3.2 Copy database connection utils
- [x] 3.3 Copy runtime config helper (with generateRuntimeConfig)
- [x] 3.4 Copy audit logger utilities
- [x] 3.5 Install dependencies (drizzle, pg, ioredis, resend)
- [x] 3.6 Test database connection with Supabase local
- [x] 3.7 Run migrations successfully

---

## Phase 4: Auth Layer
**Status**: ✅ Completed

### Files Created/Copied
**Root Server:**
- `server/utils/auth.ts` - better-auth with Polar/Stripe/email verification
- `server/utils/polar.ts` - Polar payment integration
- `server/utils/stripe.ts` - Stripe payment integration
- `server/database/schema/auth.ts` - Auth schema
- `server/api/auth/[...all].ts` - Auth API route

**Auth Layer:**
- `layers/auth/app/composables/useAuth.ts` - Client auth with Polar/Stripe
- `layers/auth/app/middleware/auth.global.ts` - Route protection
- `layers/auth/app/plugins/auth.client.ts` - Client session hydration
- `layers/auth/app/plugins/auth.server.ts` - Server session fetch
- `layers/auth/app/pages/signin/index.vue` + i18n
- `layers/auth/app/pages/signup/index.vue` + i18n
- `layers/auth/app/pages/forgot-password/index.vue` + i18n

### Completed Tasks
- [x] 4.1 Copy auth schema to root server
- [x] 4.2 Copy better-auth setup with Polar/Stripe plugins
- [x] 4.3 Copy auth API route to root server
- [x] 4.4 Copy useAuth composable with payment support
- [x] 4.5 Copy auth middleware with redirect logic
- [x] 4.6 Copy auth plugins (client + server)
- [x] 4.7 Copy auth pages with i18n (signin, signup, forgot-password)
- [x] 4.8 Test auth flow - **signup and signin working**
- [x] 4.9 Align package versions with reference code

---

## Phase 4.5: Shell Refactor (Critical Architecture Change)
**Status**: 🟡 In Progress

### Background: Why This Refactor?

The Nuxt UI Dashboard template was integrated as `layers/admin/`. However, this created an architectural problem:

**What the Dashboard Template Currently Provides:**
1. **Workspace Chrome** - Sidebar, header, navigation framework
2. **Theme System** - Light/dark mode, color theming, appearance settings
3. **Layout Components** - `UDashboardGroup`, `UDashboardSidebar`, `UDashboardPanel`
4. **Demo Features** - Inbox, Customers, Settings pages (placeholder demos)
5. **Utility Components** - TeamsMenu, UserMenu, NotificationsSlideover

**The Problem:**
The `admin` layer mixes TWO distinct concerns:
- **Orchestration**: Layout, navigation, theme (workspace shell)
- **Features**: Inbox, Customers, Home dashboard (domain features)

This violates separation of concerns. Features like Inbox should be independent layers that can be enabled/disabled. The workspace shell should be the "container" that features plug into.

### The Solution: Shell + Feature Layers

**Shell Layer** (`layers/shell/`):
- Provides the workspace chrome (sidebar, layout, theme)
- Defines navigation structure
- Contains workspace-level components (TeamsMenu, UserMenu)
- NO feature-specific pages

**Feature Layers** (each is independent):
- `layers/dashboard/` - Home page with stats/charts
- `layers/inbox/` - Inbox feature (demo)
- `layers/customers/` - Customers feature (demo)
- `layers/settings/` - Workspace settings

Features use the shell's `admin` layout but live in their own layers.

### URL Change: Tenant-based Routing

Changing from `/admin/*` to `/:tenant_slug/*` to prepare for multi-tenant SaaS:
- Old: `/admin/inbox`
- New: `/tenant_slug/inbox` (placeholder, will be dynamic later)

### Current Dashboard Structure (Before Refactor)

```
layers/admin/
├── app/
│   ├── layouts/
│   │   └── admin.vue           ← KEEP (move to shell)
│   ├── components/
│   │   ├── TeamsMenu.vue       ← KEEP (move to shell)
│   │   ├── UserMenu.vue        ← KEEP (move to shell)
│   │   ├── NotificationsSlideover.vue ← KEEP (move to shell)
│   │   ├── Home*/              ← MOVE to dashboard layer
│   │   ├── Inbox*/             ← MOVE to inbox layer
│   │   ├── Customers*/         ← MOVE to customers layer
│   │   └── Settings*/          ← MOVE to settings layer
│   ├── pages/
│   │   ├── admin.vue           ← RENAME to [tenant_slug].vue
│   │   └── admin/
│   │       ├── index.vue       ← MOVE to dashboard layer
│   │       ├── inbox.vue       ← MOVE to inbox layer
│   │       ├── customers.vue   ← MOVE to customers layer
│   │       └── settings/       ← MOVE to settings layer
│   ├── composables/
│   │   └── useDashboard.ts     ← KEEP (move to shell)
│   └── utils/
│       └── types.ts            ← KEEP (move to shell)
└── nuxt.config.ts
```

### Target Structure (After Refactor)

```
layers/
├── shell/                      ← Workspace chrome
│   ├── app/
│   │   ├── layouts/admin.vue
│   │   ├── pages/[tenant_slug].vue  ← Route wrapper
│   │   ├── components/
│   │   │   ├── TeamsMenu.vue
│   │   │   ├── UserMenu.vue
│   │   │   └── NotificationsSlideover.vue
│   │   ├── composables/useDashboard.ts
│   │   └── utils/types.ts
│   └── nuxt.config.ts
│
├── dashboard/                  ← Home/Analytics feature
│   ├── app/
│   │   ├── pages/[tenant_slug]/index.vue
│   │   └── components/Home*/
│   └── nuxt.config.ts (extends: shell)
│
├── inbox/                      ← Inbox feature
│   ├── app/
│   │   ├── pages/[tenant_slug]/inbox.vue
│   │   └── components/Inbox*/
│   └── nuxt.config.ts (extends: shell)
│
├── customers/                  ← Customers feature
│   ├── app/
│   │   ├── pages/[tenant_slug]/customers.vue
│   │   └── components/Customers*/
│   └── nuxt.config.ts (extends: shell)
│
└── settings/                   ← Settings feature
    ├── app/
    │   ├── pages/[tenant_slug]/settings/
    │   └── components/Settings*/
    └── nuxt.config.ts (extends: shell)
```

Root app is the orchestrator - it decides which layers are active. Shell layer provides the workspace - layout, sidebar, theme. 
Feature layers fill the workspace - their pages use shell's layout.


### Tasks

**Preparation:**
- [x] 4.5.1 Fix 404: Remove `/admin/dashboard` redirect in auth middleware
- [x] 4.5.2 Commit current progress before refactor

**Shell Layer Creation:**
- [x] 4.5.3 Create `layers/shell` (new, alongside admin for safety)
- [x] 4.5.4 Update shell nuxt.config.ts
- [x] 4.5.5 Copy layout, TeamsMenu, UserMenu, NotificationsSlideover to shell
- [x] 4.5.6 Copy useDashboard composable to shell
- [x] 4.5.7 Create `pages/[tenant_slug].vue` wrapper
- [x] 4.5.8 Update all route references from `/admin` to `/${tenant_slug}`

**Feature Layer Creation:**
- [x] 4.5.9 Create `layers/dashboard/` with Home page + components
- [x] 4.5.10 Create `layers/inbox/` with Inbox page + components
- [x] 4.5.11 Create `layers/customers/` with Customers page + components
- [x] 4.5.12 Create `layers/settings/` with Settings pages + components

**Integration:**
- [x] 4.5.13 Update root `nuxt.config.ts` to extend all new layers
- [x] 4.5.14 Update `app.css` with `@source` directives for new layers
- [x] 4.5.15 Update auth middleware for new route structure
- [x] 4.5.16 Update navigation links in shell layout

**Cleanup:**
- [x] 4.5.17 Delete old `layers/admin` directory
- [x] 4.5.18 Copy server APIs to root server directory
- [x] 4.5.19 Copy types to shell layer

**Verification:**
- [ ] 4.5.20 Test all pages render correctly
- [ ] 4.5.21 Test auth flow still works
- [ ] 4.5.22 Test navigation between features

**Commits Made:**
1. `64024ce` - Create shell + feature layer structure
2. `fae3e18` - Add nuxt configs and tenant_slug routes
3. `ba713e2` - Add types and copy server APIs
4. `e7fec65` - Remove old admin layer
5. `69d91b2` - Fix remaining /admin URLs to use tenant_slug

---

## Phase 5: User Management Layer
**Status**: ⬜ Not Started

### Note
Replaces old "Admin Enhancement" phase. User management is a distinct feature layer.

### Files to Add
- `layers/user-management/app/pages/[tenant_slug]/users/`
- `layers/user-management/app/components/`
- `server/api/users/` - User CRUD APIs

### Tasks
- [ ] 5.1 Create user-management layer
- [ ] 5.2 Add user list page with AdminTable
- [ ] 5.3 Add user CRUD APIs
- [ ] 5.4 Add role management
- [ ] 5.5 Add audit log viewing
- [ ] 5.6 Test user management
- [ ] 5.7 Commit: "feat(user-management): add user management layer"

---

## Phase 6: Billing Layer
**Status**: ⬜ Not Started

### Files to Copy/Create
- `server/utils/stripe.ts` → root server
- `server/utils/polar.ts` → root server
- `server/utils/paymentGatewayFactory.ts` → root server
- Pricing pages → `layers/billing/app/pages/`

### Tasks
- [ ] 6.1 Copy payment gateway utilities
- [ ] 6.2 Set up Stripe plugin in better-auth
- [ ] 6.3 Set up Polar plugin in better-auth
- [ ] 6.4 Create pricing page in billing layer
- [ ] 6.5 Test billing flow
- [ ] 6.6 Commit: "feat(billing): add billing layer"

---

## Phase 7: Files Layer
**Status**: ⬜ Not Started

### Files to Copy/Create
- `server/database/schema/file.ts` → root server
- `server/services/file/` → root server
- `server/api/file/` → root server
- `app/composables/useFileManager.ts` → `layers/files/app/composables/`

### Tasks
- [ ] 7.1 Copy file schema to root server
- [ ] 7.2 Copy file services to root server
- [ ] 7.3 Copy file API routes to root server
- [ ] 7.4 Copy useFileManager to files layer
- [ ] 7.5 Add file management page to admin
- [ ] 7.6 Test file upload/download
- [ ] 7.7 Commit: "feat(files): add file management layer"

---

## Phase 8: Landing Page & Integration
**Status**: ⬜ Not Started

### Tasks
- [ ] 8.1 Create public landing page layout
- [ ] 8.2 Create landing page with pricing CTA
- [ ] 8.3 Integrate all layers
- [ ] 8.4 Test full application flow
- [ ] 8.5 Commit: "feat: add landing page and integration"

---

## Phase 9: Environment & Deployment
**Status**: ⬜ Not Started

### Tasks
- [ ] 9.1 Create `.env.example` with all required variables
- [ ] 9.2 Set up deployment config
- [ ] 9.3 Configure database migrations
- [ ] 9.4 Test production build
- [ ] 9.5 Commit: "chore: add deployment configuration"

---

## Phase 10: Testing & Documentation
**Status**: ⬜ Not Started

### Tasks
- [ ] 10.1 Set up Vitest configuration
- [ ] 10.2 Add unit tests for critical paths
- [ ] 10.3 Update README.md
- [ ] 10.4 Document layer architecture
- [ ] 10.5 Final review and cleanup
- [ ] 10.6 Commit: "docs: add documentation and tests"

---

## Decisions Log

| ID | Decision | Rationale |
|----|----------|-----------|
| D-001 | Use () for co-located components | Cleaner than pages:extend hook |
| D-002 | Server code stays in root | Avoid cross-layer import issues |
| D-003 | Admin UI from Nuxt UI template | Professional dashboard UI out of box |
| D-004 | Database schemas in root server | Single source of truth for DB |
| D-005 | Auth setup in root, composables in layer | Shared auth instance, layer-specific usage |
| D-006 | `@source` directive for layers | Required for Tailwind CSS v4 to scan layer files |
| D-007 | Package versions match reference | Avoid dependency conflicts with better-auth ecosystem |
| D-008 | Auth pages use `layout: false` | Standalone pages without default layout wrapper |
| D-009 | Shell + Feature layers split | Clean separation: shell provides chrome, features provide pages |
| D-010 | Tenant-based URLs (`/:tenant_slug/*`) | Prepare for multi-tenant SaaS, placeholder for now |
| D-011 | Shell defines navigation | Features provide pages, shell configures sidebar nav |

---

## Progress Tracking

| Phase | Status | Started | Completed |
|-------|--------|---------|-----------|
| 0. Project Setup | ✅ | Dec 15 | Dec 15 |
| 1. Layer Scaffolding | ✅ | Dec 15 | Dec 15 |
| 2. Shared Layer | ✅ | Dec 15 | Dec 16 |
| 3. Database Foundation | ✅ | Dec 15 | Dec 16 |
| 4. Auth Layer | ✅ | Dec 16 | Dec 16 |
| 4.5 Shell Refactor | 🟡 | Dec 16 | - |
| 5. User Management | ⬜ | - | - |
| 6. Billing Layer | ⬜ | - | - |
| 7. Files Layer | ⬜ | - | - |
| 8. Landing & Integration | ⬜ | - | - |
| 9. Environment & Deploy | ⬜ | - | - |
| 10. Testing & Docs | ⬜ | - | - |

**Legend**: ⬜ Not Started | 🟡 In Progress | ✅ Completed | ❌ Blocked
