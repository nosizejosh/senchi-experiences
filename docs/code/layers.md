# Nuxt Layers Architecture Guide

> Based on [Building a Modular Monolith with Nuxt Layers](https://alexop.dev/posts/nuxt-layers-modular-monolith/) by Alexander Op
> Reference implementation: [nuxt-layer-example](https://github.com/alexanderop/nuxt-layer-example)

---

## Overview

Nuxt Layers allow building modular monolith architectures with clean boundaries and enforced separation of concerns, without the complexity of microservices.

### Key Principles

1. **Feature layers are independent** - They don't import from each other
2. **Shared layer is the foundation** - Common UI, utilities, types
3. **App root is the orchestrator** - Combines layers, handles cross-feature logic
4. **Explicit imports with `#layers/` aliases** - Not auto-imports

---

## Architecture Structure

```
nuxt-layers-starter/
├── layers/
│   ├── shared/          # Foundation: UI components, utilities (no dependencies)
│   ├── auth/            # Auth feature: depends on shared only
│   ├── billing/         # Billing feature: depends on shared only
│   ├── files/           # Files feature: depends on shared only
│   └── admin/           # Admin feature: depends on shared only
├── app/                 # Composition layer: orchestrates all features
└── nuxt.config.ts       # Root config - layers auto-discovered
```

### Layer Dependency Graph

```
shared ← auth
       ← billing
       ← files
       ← admin

app root → (can import from all layers)
```

**Critical Rule**: Feature layers (auth, billing, files, admin) NEVER import from each other. If two features need shared code, it goes in the `shared` layer.

---

## How Layer Imports Work

### ❌ Wrong: Relative Paths

```typescript
// Don't do this - fragile and unclear
import type { User } from '../../../types'
import { useAuth } from '../../composables/useAuth'
```

### ❌ Wrong: Auto-imports Between Layers

```typescript
// Don't rely on auto-imports for cross-layer code
// ESLint plugin can't enforce boundaries with auto-imports
const auth = useAuth() // Where does this come from?
```

### ✅ Correct: Named Path Aliases

```typescript
// Clear, explicit imports using #layers/ alias
import type { User } from '#layers/auth/types'
import { useAuth } from '#layers/auth/composables/useAuth'
import ProductCard from '#layers/products/components/ProductCard.vue'
```

---

## Layer Configuration

### Each Layer's nuxt.config.ts

```typescript
// layers/shared/nuxt.config.ts
export default defineNuxtConfig({
  $meta: {
    name: 'shared',
    description: 'Shared UI components and utilities'
  }
})
```

```typescript
// layers/auth/nuxt.config.ts
export default defineNuxtConfig({
  $meta: {
    name: 'auth',
    description: 'Authentication feature'
  }
})
```

### Root nuxt.config.ts - Path Aliases

```typescript
// nuxt.config.ts
export default defineNuxtConfig({
  alias: {
    '#layers': './layers'
  },
  // Nuxt auto-discovers layers in layers/ directory
})
```

---

## ESLint Configuration for Layer Boundaries

### Installation

```bash
npm install -D eslint-plugin-nuxt-layers
```

### Configuration (eslint.config.mjs)

```javascript
import nuxtLayers from 'eslint-plugin-nuxt-layers'

export default [
  {
    plugins: {
      'nuxt-layers': nuxtLayers,
    },
    rules: {
      'nuxt-layers/layer-boundaries': [
        'error',
        {
          root: 'layers',
          aliases: ['#layers', '@layers'],
          layers: {
            // Shared cannot import from any other layer
            shared: [],
            // Feature layers can only import from shared
            auth: ['shared'],
            billing: ['shared'],
            files: ['shared'],
            admin: ['shared'],
            // App root can import from all layers (implicit)
          },
        },
      ],
    },
  },
]
```

### What ESLint Enforces

The plugin detects violations in:
- ES6 imports (`import { x } from '#layers/...'`)
- Dynamic imports (`import('#layers/...')`)
- CommonJS requires
- Export statements

**Important**: The ESLint plugin only works with explicit imports using `#layers/` aliases. It cannot enforce boundaries with Nuxt's auto-import feature.

---

## Orchestration Pattern

### Feature Layer (Independent)

```vue
<!-- layers/products/components/ProductCard.vue -->
<script setup lang="ts">
import type { Product } from '#layers/products/types'

const props = defineProps<{ product: Product }>()
const emit = defineEmits<{ select: [productId: string] }>()
</script>

<template>
  <UCard>
    <h3>{{ product.name }}</h3>
    <UButton @click="emit('select', product.id)">
      View Details
    </UButton>
  </UCard>
</template>
```

### App Root (Orchestrator)

```vue
<!-- app/pages/index.vue -->
<script setup lang="ts">
import { useProductsStore } from '#layers/products/stores/useProductsStore'
import { useCartStore } from '#layers/cart/stores/useCartStore'
import ProductCard from '#layers/products/components/ProductCard.vue'

const products = useProductsStore()
const cart = useCartStore()

// App root combines features
function handleProductSelect(productId: string) {
  const product = products.getById(productId)
  if (product) {
    cart.addItem(product)
  }
}
</script>

<template>
  <ProductCard
    v-for="product in products.items"
    :key="product.id"
    :product="product"
    @select="handleProductSelect"
  />
</template>
```

---

## Common Gotchas

### 1. Auto-Import Limitation

The ESLint plugin **does not work** with Nuxt's auto-import feature. You must use explicit imports with `#layers/` aliases for boundary enforcement.

### 2. Layer CSS

CSS files in layers use relative paths, not `~` alias:

```typescript
// layers/admin/nuxt.config.ts
export default defineNuxtConfig({
  css: ['./app/assets/css/main.css']  // Relative to layer root
})
```

### 3. Types Location

Keep types within their layer and export them:

```
layers/auth/
├── types/
│   └── index.ts
└── nuxt.config.ts
```

Import using the alias:

```typescript
import type { User } from '#layers/auth/types'
```

### 4. Server Routes

Server routes in layers are automatically merged. Use naming conventions to avoid conflicts:

```
layers/auth/server/api/auth/[...].ts     → /api/auth/...
layers/admin/server/api/admin/[...].ts   → /api/admin/...
```

---

## Our Layer Structure

### Current Architecture (Post Phase 4.5 Refactor)

```
layers/
├── shared/              # Foundation: utils, types, zod re-exports, AdminTable
├── auth/                # Authentication: signin, signup, forgot/reset password, profile
├── shell/               # Workspace chrome: layout, sidebar, theme, navigation
├── dashboard/           # Dashboard home page + analytics components
├── inbox/               # Inbox feature
├── customers/           # Customers feature  
├── settings/            # Settings pages
├── system-maintenance/  # System admin: audit logs, db stats, users, subscriptions, migration
├── billing/             # (Future) Subscriptions, payments, pricing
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
       ← billing (future)
       ← files (future)

app root → orchestrates all layers
```

### Layer Details

| Layer | Purpose | Dependencies | URL Pattern |
|-------|---------|--------------|-------------|
| `shared` | Base utils, types, zod, AdminTable | None | N/A |
| `auth` | Authentication flows | shared | `/signin`, `/signup`, `/forgot-password`, `/reset-password`, `/profile` |
| `shell` | Workspace layout, sidebar, theme | shared | Provides layout for `/:tenant_slug/*` |
| `dashboard` | Home/analytics page | shell, shared | `/:tenant_slug` |
| `inbox` | Inbox feature | shell, shared | `/:tenant_slug/inbox` |
| `customers` | Customers feature | shell, shared | `/:tenant_slug/customers` |
| `settings` | Settings pages | shell, shared | `/:tenant_slug/settings/*` |
| `system-maintenance` | System admin pages | shell, shared | `/:tenant_slug/system/*` |
| `billing` | Subscriptions, pricing | shared | `/:tenant_slug/billing`, `/pricing` |
| `files` | File upload, storage | shell, shared | `/:tenant_slug/files` |

### Shell vs Feature Layer Pattern

**Shell Layer** provides:
- Workspace layout (`admin.vue`)
- Sidebar navigation
- Theme/color customization
- `useDashboard` composable
- Types used by features

**Feature Layers** provide:
- Pages under `pages/admin/[tenant_slug]/`
- Feature-specific components
- Extend shell (which extends shared)

The root app (orchestrator) decides which layers are active via `nuxt.config.ts extends`.

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md) - High-level architecture
- [Admin API](./05-admin-api.md) - AdminTable and system-maintenance
- [Configuration](./08-configuration.md) - Layer configuration
- [Project Overview](./09-project-overview.md) - Full project guide

---

## References

- [Nuxt Layers Documentation](https://nuxt.com/docs/4.x/getting-started/layers)
- [Building a Modular Monolith with Nuxt Layers](https://alexop.dev/posts/nuxt-layers-modular-monolith/)
- [nuxt-layer-example](https://github.com/alexanderop/nuxt-layer-example)
- [eslint-plugin-nuxt-layers](https://www.npmjs.com/package/eslint-plugin-nuxt-layers)
