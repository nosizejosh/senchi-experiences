# CLAUDE.md — Senchi Experiences

Themed booking and experiences site for the Senchi retreat in Ghana. Phase 0 live by 28 Feb 2027.

## Commands

```bash
npm run dev          # dev server
npm run build        # production build (must pass before merging)
npm run test:run     # unit tests (102 tests across 7 files)
npm run db:generate  # generate drizzle migrations
npm run db:migrate   # apply drizzle migrations
```

## Critical rules — read first

**The browser never marks anything paid.**
Booking state is advanced only by the server after re-verifying with Paystack.
Never set payment/booking status to "paid"/"confirmed" from frontend code.

**NEVER open, print or copy any `.env` file or secret.**
If you need to know which env vars exist, read `.env.example`.

## Layer architecture

```
nuxt.config.ts extends: [
  layers/payments,       # Paystack hosted checkout
  layers/dashboard,      # admin/app shell
  layers/inbox,          # messaging
  layers/customers,      # guest CRM (rename pending: guests)
  layers/settings,       # user/org settings
  layers/system-maintenance,
  layers/files,          # S3/R2 file manager
  layers/auth            # Better-Auth (must be last)
]
```

New domain layers (Steps 6+): `themes`, `catalogue`, `booking`, `messaging`, `seo`.

## Payments layer (`layers/payments/`)

Paystack hosted checkout — collect-only, no transfers.

```
server/utils/paystack.ts         initializeCheckout, verifyTransaction, createRefund
server/utils/paystackWebhook.ts  verifyPaystackWebhook (dual-sig)
server/api/payments/initialize.post.ts    POST /api/payments/initialize
server/api/payments/verify/[ref].get.ts  GET  /api/payments/verify/:ref
server/api/payments/webhooks/paystack.post.ts  POST /api/payments/webhooks/paystack
```

**Amount is always in pesewas** (Ghana cedis × 100, positive integer).
**Reference format:** `<booking-code>-<attempt>` e.g. `SNCH-001-1`.
**Currency:** `GHS`. **Channels:** `['mobile_money', 'card']`.

Webhook dual-signature: `Paystack-Signature` (new, 300 s window) → `X-Paystack-Signature` (legacy fallback).
Idempotency key: `${eventName}:${data.id}` via `processWebhookIdempotent`.

## Runtime config keys

| Key | Purpose |
|-----|---------|
| `NUXT_PAYSTACK_SECRET_KEY` | Paystack secret key |
| `NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET` | Paystack webhook signing secret (new format) |
| `NUXT_DATABASE_URL` | Postgres (Supabase, London region) |
| `NUXT_REDIS_URL` | Redis (pg-boss jobs) |
| `NUXT_BETTER_AUTH_SECRET` | Better-Auth JWT secret |

Full list: `.env.example`.

## Tech stack

- **Nuxt 4** + **Nuxt UI 4**, Better-Auth 1.7.x, Drizzle ORM 0.45.x (Postgres/Supabase)
- **Vitest** for unit tests — no browser tests yet (Playwright added in a later step)
- **Railway** hosting (EU), **Cloudflare** CDN, **Supabase** Postgres (London)

## Booking state machine

```
requested → quoted → awaiting_payment → awaiting_partner
         → confirmed → balance_due → paid → completed
         → cancelled | refunded | expired
```

## Planning docs

- Site plan: https://claude.ai/artifact/UWeHMXaMcSBdjpmM7LJ69j
- Phase 0 PRD: https://claude.ai/artifact/QhL8Utpo2JajBvPkx8M9EZ
- TRD: https://claude.ai/artifact/25t7LzfDaLAcgMr6v27AKg
