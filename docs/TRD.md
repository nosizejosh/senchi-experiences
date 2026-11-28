# Technical Requirements Document — Senchi Experiences

Phase 0 target: 28 February 2027.  
Phase 0 scope: 7 bookable themes + 3 interest-list; guided 4–6 screen booking form; Paystack hosted checkout; WhatsApp confirmations; admin screen.

---

## Stack

| Layer | Choice |
|-------|--------|
| Framework | Nuxt 4 + Nuxt UI 4 |
| Auth | Better-Auth 1.7.x |
| Database ORM | Drizzle ORM 0.45.x |
| Database | Supabase Postgres (London region) |
| Cache | Redis (ioredis), falls back to in-memory |
| Job queue | pg-boss 12.x (Postgres-backed, same DB) |
| Payments | Paystack hosted checkout |
| Messaging | WhatsApp Cloud API (Meta) — planned layers/messaging |
| Hosting | Railway (EU region) |
| CDN | Cloudflare |

---

## Hosting — Railway

### Architecture

One Railway service runs a **single Node.js process** that contains both the Nuxt HTTP server and the pg-boss job worker. pg-boss starts in a Nitro server plugin (`server/plugins/pgboss.ts`) when `NUXT_DATABASE_URL` is set; it uses the same Postgres connection pool as Drizzle.

```
Railway service (Node 22)
├── Nuxt server  → handles HTTP (Nitro, node-server preset)
└── pg-boss      → processes async jobs (payments, WhatsApp, etc.)
       └── uses the same NUXT_DATABASE_URL as Drizzle
```

### Deploy steps

#### 1. Create the service

1. In Railway dashboard → **New Project** → **Deploy from GitHub repo** → select `nosizejosh/senchi-experiences`.
2. Set **Service name**: `senchi-web`.

#### 2. Build & start commands

| Setting | Value |
|---------|-------|
| Build command | `npm ci --legacy-peer-deps && npm run build` |
| Start command | `node .output/server/index.mjs` |
| Node version | 22 |

#### 3. Environment variables

Set all of the following in the Railway service **Variables** tab:

```
NODE_ENV=production
NUXT_NITRO_PRESET=node-server
PORT=3000

# App identity
NUXT_APP_URL=https://<your-railway-domain>
NUXT_APP_NAME=Senchi Experiences
NUXT_APP_REPO=nosizejosh/senchi-experiences
NUXT_APP_NOTIFY_EMAIL=hello@senchi.com
NUXT_APP_CONTACT_EMAIL=hello@senchi.com

# Auth — generate with: openssl rand -hex 32
NUXT_BETTER_AUTH_SECRET=<32-byte hex>

# Bootstrap — remove after first login
NUXT_SUPER_ADMIN_EMAILS=<your-email>
NUXT_SUPER_ADMIN_INITIAL_PASSWORD=<strong-temp-password>

# Database (Supabase, London)
NUXT_DATABASE_URL=postgresql://postgres:<pw>@db.<project>.supabase.co:5432/postgres

# Cache (optional — falls back to in-memory if not set)
NUXT_REDIS_URL=redis://default:<pw>@<host>:6379

# Paystack (use test keys for staging)
NUXT_PAYSTACK_SECRET_KEY=sk_test_...
NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET=<from Paystack dashboard>

# Email (Resend)
NUXT_RESEND_API_KEY=re_...

# File storage (optional for Phase 0)
NUXT_APP_STORAGE=local
```

> **Security**: Remove `NUXT_SUPER_ADMIN_INITIAL_PASSWORD` from the Railway variables after the first login and password change.

#### 4. Health check

Railway health check path: `GET /api/health`

Expected response:
```json
{ "ok": true, "ts": "2027-01-01T00:00:00.000Z", "db": true, "worker": true }
```

Configure in Railway service settings:
- **Health check path**: `/api/health`
- **Health check timeout**: 30s

#### 5. Migrations

Migrations are SQL files in `supabase/migrations/`. Run them against Supabase **before first deploy** using the Supabase CLI or dashboard:

```bash
npx supabase db push --db-url "$NUXT_DATABASE_URL"
```

pg-boss creates its own `pgboss` schema in the same database on first startup — no manual migration needed.

#### 6. Webhook URL

After deploy, register the Paystack webhook in Paystack dashboard → Settings → Webhooks:
```
https://<railway-domain>/api/payments/webhooks/paystack
```

---

## Booking state machine

```
requested → quoted → awaiting_payment → awaiting_partner
         → confirmed → balance_due → paid → completed
         → cancelled | refunded | expired
```

---

## Payment flow (Paystack hosted checkout)

1. Server calls `POST /api/payments/initialize` → returns `authorizationUrl`
2. Guest is redirected to Paystack checkout page
3. Guest pays (mobile money or card)
4. Paystack calls `POST /api/payments/webhooks/paystack` with `charge.success`
5. Webhook verifies dual signature, deduplicates by `event:data.id`, queues a pg-boss job
6. pg-boss job calls `verifyTransaction`, checks amount/currency/reference, advances booking state
7. Server sends WhatsApp confirmation (Phase 0: manual / WhatsApp Cloud API in layers/messaging)

**The browser never marks anything paid.**

---

## Security decisions

| Concern | Decision |
|---------|----------|
| Webhook authenticity | Dual-sig: `Paystack-Signature` (new) → `X-Paystack-Signature` (legacy fallback) |
| Replay protection | Reject `Paystack-Signature` timestamps > 300 s off |
| Idempotency | Webhook events keyed by `${eventName}:${data.id}` via `processWebhookIdempotent` |
| Payment confirmation | Server re-verifies with Paystack before advancing booking state |
| Secrets | Never in source; never logged; `.env.example` documents required keys |
