# Configuration

This document covers the runtime configuration system, environment variables, and deployment settings.

## Table of Contents

- [Overview](#overview)
- [Runtime Configuration](#runtime-configuration)
- [Environment Variables](#environment-variables)
- [Nuxt Configuration](#nuxt-configuration)
- [Deployment Presets](#deployment-presets)
- [Key Files](#key-files)

---

## Overview

Configuration is managed through:

- **Environment variables** (`.env` file)
- **Runtime config** (`server/utils/runtimeConfig.ts`)
- **Nuxt config** (`nuxt.config.ts`)

---

## Runtime Configuration

**File:** `server/utils/runtimeConfig.ts`

```typescript
export const generateRuntimeConfig = () => ({
  // Deployment preset
  preset: process.env.NUXT_NITRO_PRESET,
  
  // Authentication
  betterAuthSecret: process.env.NUXT_BETTER_AUTH_SECRET,
  
  // Stripe
  stripeSecretKey: process.env.NUXT_STRIPE_SECRET_KEY,
  stripeWebhookSecret: process.env.NUXT_STRIPE_WEBHOOK_SECRET,
  stripePriceIdProMonth: process.env.NUXT_STRIPE_PRICE_ID_PRO_MONTH,
  stripePriceIdProYear: process.env.NUXT_STRIPE_PRICE_ID_PRO_YEAR,
  
  // Polar
  polarServer: process.env.NUXT_POLAR_SERVER,
  polarAccessToken: process.env.NUXT_POLAR_ACCESS_TOKEN,
  polarWebhookSecret: process.env.NUXT_POLAR_WEBHOOK_SECRET,
  polarProductIdProMonth: process.env.NUXT_POLAR_PRODUCT_ID_PRO_MONTH,
  polarProductIdProYear: process.env.NUXT_POLAR_PRODUCT_ID_PRO_YEAR,
  
  // Email
  resendApiKey: process.env.NUXT_RESEND_API_KEY,
  
  // OAuth
  githubClientId: process.env.NUXT_GH_CLIENT_ID,
  githubClientSecret: process.env.NUXT_GH_CLIENT_SECRET,
  googleClientId: process.env.NUXT_GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.NUXT_GOOGLE_CLIENT_SECRET,
  
  // Database
  redisUrl: process.env.NUXT_REDIS_URL,
  databaseUrl: process.env.NUXT_DATABASE_URL,
  
  // Public config (exposed to client)
  public: {
    baseURL: process.env.NUXT_APP_URL,
    // The brand's settings too: read them through siteBrand() and useSiteBrand() (D355)
    brandName: process.env.NUXT_PUBLIC_BRAND_NAME,
    appEnv: process.env.NODE_ENV,
    appRepo: process.env.NUXT_APP_REPO,
    appNotifyEmail: process.env.NUXT_APP_NOTIFY_EMAIL,
    appContactEmail: process.env.NUXT_APP_CONTACT_EMAIL,
    payment: process.env.NUXT_PAYMENT || 'stripe',
    auth: {
      redirectUserTo: '/',
      redirectGuestTo: '/signin'
    }
  }
})
```

### Accessing Configuration

**Server-side:**
```typescript
import { runtimeConfig } from '~~/server/utils/runtimeConfig'

// Access private config
const dbUrl = runtimeConfig.databaseUrl

// Access public config
const { name } = siteBrand()
```

**Client-side:**
```typescript
const config = useRuntimeConfig()

// Only public config is available
const { name } = useSiteBrand()
```

---

## Environment Variables

### Required Variables

```env
# Application
NUXT_APP_URL=http://localhost:3000
NUXT_PUBLIC_BRAND_NAME="Your brand"
NODE_ENV=development

# Authentication
NUXT_BETTER_AUTH_SECRET=your-secret-key-min-32-chars

# Database
NUXT_DATABASE_URL=postgresql://user:password@localhost:5432/database
NUXT_REDIS_URL=redis://127.0.0.1:6379

# Email
NUXT_RESEND_API_KEY=re_...
NUXT_APP_NOTIFY_EMAIL=noreply@yourdomain.com
```

### Payment Configuration

**Multi-provider payment configuration**
```env
NUXT_PAYMENT_PROVIDERS=stripe,polar              # Active providers
NUXT_DEFAULT_PAYMENT_PROVIDER=polar              # Primary provider
NUXT_FALLBACK_PAYMENT_PROVIDERS=stripe            # Backup providers

# Backward compatibility (single provider)
NUXT_PAYMENT=polar                                # Still supported

# Stripe
NUXT_STRIPE_SECRET_KEY=sk_test_...
NUXT_STRIPE_WEBHOOK_SECRET=whsec_...
NUXT_STRIPE_PRICE_ID_PRO_MONTH=price_...
NUXT_STRIPE_PRICE_ID_PRO_YEAR=price_...

# Polar
NUXT_POLAR_SERVER=sandbox  # or 'production'
NUXT_POLAR_ACCESS_TOKEN=polar_...
NUXT_POLAR_WEBHOOK_SECRET=pol_...
NUXT_POLAR_PRODUCT_ID_PRO_MONTH=prod_...
NUXT_POLAR_PRODUCT_ID_PRO_YEAR=prod_...
```

### OAuth Configuration

```env
# GitHub
NUXT_GH_CLIENT_ID=...
NUXT_GH_CLIENT_SECRET=...

# Google
NUXT_GOOGLE_CLIENT_ID=...
NUXT_GOOGLE_CLIENT_SECRET=...
```

### Deployment Configuration

```env
# Node.js server
NUXT_NITRO_PRESET=node-server

# Cloudflare Pages
NUXT_NITRO_PRESET=cloudflare-pages
NUXT_CF_HYPERDRIVE_ID=...
```

---

## Nuxt Configuration

**File:** `nuxt.config.ts`

```typescript
export default defineNuxtConfig({
  compatibilityDate: '2025-07-22',
  devtools: { enabled: true },
  
  // CSS
  css: ['~/assets/css/main.css'],
  
  // Layers (modular architecture)
  extends: [
    './layers/shared',
    './layers/auth',
    './layers/shell',
    './layers/dashboard',
    './layers/inbox',
    './layers/customers',
    './layers/settings',
    './layers/system-maintenance'
  ],
  
  // Modules
  modules: [
    '@nuxt/ui',
    '@nuxt/eslint',
    '@nuxtjs/i18n',
    '@nuxtjs/seo',
    'nuxt-echarts',
    ...(process.env.NUXT_NITRO_PRESET !== 'node-server' ? ['@nuxthub/core'] : [])
  ],
  
  // NuxtHub (for edge deployments)
  ...(process.env.NUXT_NITRO_PRESET !== 'node-server' ? {
    hub: {
      workers: true,
      kv: true,
      blob: true,
      bindings: {
        hyperdrive: {
          HYPERDRIVE: process.env.NUXT_CF_HYPERDRIVE_ID
        }
      }
    }
  } : {}),
  
  // i18n (starter example; Senchi removed @nuxtjs/i18n in D58: see docs/code/32-i18n.md)
  i18n: {
    vueI18n: '~/i18n/i18n.config.ts',
    baseUrl: process.env.NUXT_APP_URL,
    locales: [
      { code: 'en', language: 'en-US', name: 'English' },
      { code: 'fr', language: 'fr-FR', name: 'Français' }
    ],
    defaultLocale: 'en'
  },
  
  // SEO
  sitemap: {
    exclude: ['/admin/**', '/403', '/profile']
  },
  robots: {
    disallow: ['/admin', '/profile']
  },
  
  // Runtime config
  runtimeConfig: generateRuntimeConfig(),
  
  // Nitro (server) configuration
  nitro: {
    preset: process.env.NUXT_NITRO_PRESET,
    rollupConfig: {
      external: process.env.NUXT_NITRO_PRESET != 'node-server' ? ['pg-native'] : undefined
    }
  }
})
```

---

## Deployment Presets

### Node.js Server

Best for: VPS, Docker, traditional hosting

```env
NUXT_NITRO_PRESET=node-server
```

Features:
- Singleton database pool
- Redis for caching
- Direct file system access

### Cloudflare Pages

Best for: Edge deployment, global distribution

```env
NUXT_NITRO_PRESET=cloudflare-pages
```

Features:
- Cloudflare Hyperdrive for database
- NuxtHub KV for caching
- Cloudflare R2 for storage

### Configuration by Preset

| Feature | node-server | cloudflare-pages |
|---------|-------------|------------------|
| Database | Direct PostgreSQL | Hyperdrive |
| Cache | Redis | hubKV |
| Storage | Local/R2/S3 | R2 |
| Pool | Singleton | Per-request |

---

## Key Files

| File | Purpose |
|------|---------|
| `.env` | Environment variables |
| `server/utils/runtimeConfig.ts` | Runtime config generation |
| `nuxt.config.ts` | Nuxt configuration |
| `wrangler.example.toml` | Cloudflare Workers config |

---

## Security Best Practices

1. **Never commit `.env`** - Add to `.gitignore`
2. **Use strong secrets** - Generate with `openssl rand -base64 32`
3. **Rotate secrets regularly** - Especially `NUXT_BETTER_AUTH_SECRET`
4. **Use environment-specific values** - Different keys for dev/staging/prod
5. **Validate required variables** - Check at startup

---

## Related Documentation

- [Architecture Overview](./00-architecture-overview.md)
- [Caching](./07-caching-and-drivers.md) - Redis/KV setup
- [Payments](./03-billing.md) - Payment provider config
- [Layers](./layers.md) - Layer architecture
