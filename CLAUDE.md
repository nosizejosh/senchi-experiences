# CLAUDE.md — Senchi Experiences

Themed booking and experiences site for the Senchi retreat in Ghana. Phase 0 live by 28 Feb 2027.

## Commands

```bash
npm run dev          # dev server
npm run build        # production build (must pass before merging)
npm run test:run     # unit tests (119 tests across 8 files)
npm run db:generate  # generate drizzle migrations
npm run db:migrate   # apply drizzle migrations
```

## Before any task

1. Read `docs/decisions.md` (approved decisions, newest at the bottom) and the doc for the area you are changing: `docs/PRD.md`, `docs/TRD.md`, `docs/build-plan.md`. While those are placeholders, the Claude Doc drafts they link to are drafts, not decisions.
2. If the code needs to differ from a decision or doc, add a dated entry to `docs/decisions.md` in the same pull request (decision, why, what it replaces). Never change course silently.
3. The docs guard fails any pull request that touches schema, seeds, pricing, policies or payments without a `docs/` change.
4. The default branch is `master`. Open pull requests against it; Josh merges.

The older files in `docs/code/`, `docs/implementation/` and `docs/migration/` come from NuxtLayersStarter. Where they mention billing, Stripe, Polar or subscriptions, they no longer apply.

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

Paystack hosted checkout for guest collections, plus partner payouts (D12): `server/services/payouts` holds the PayoutAdapter interface, Paystack, Flutterwave and PawaPay adapters and per-country routing (Ghana → Paystack). Payouts are off unless `NUXT_PAYOUTS_ENABLED=true`; amounts are integer pesewas; never log keys or phone numbers.

```
server/utils/paystack.ts         initializeCheckout, verifyTransaction, createRefund
server/utils/paystackWebhook.ts  verifyPaystackWebhook (dual-sig)
server/api/payments/initialize.post.ts    POST /api/payments/initialize
server/api/payments/verify/[ref].get.ts  GET  /api/payments/verify/:ref
server/api/payments/webhooks/paystack.post.ts  POST /api/payments/webhooks/paystack (charges, refunds, transfers)
server/api/payments/payouts/index.post.ts      POST /api/payments/payouts (admin only; pays one partner)
server/utils/payouts.ts          usePayoutService() from runtime config
server/services/payouts/         types, index (routing, master switch), adapters/{paystack,flutterwave,pawapay}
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
| `NUXT_PAYOUTS_ENABLED` | Partner payouts master switch; default false |
| `NUXT_PAYOUT_GATEWAY_GH`, `NUXT_PAYOUT_GATEWAY_DEFAULT` | Optional payout gateway overrides: paystack, flutterwave, pawapay |
| `NUXT_DATABASE_URL` | Postgres (Supabase, London region) |
| `NUXT_REDIS_URL` | Optional cache driver from the starter; falls back to in-memory. Not needed in Phase 0. pg-boss keeps its jobs in Postgres, not Redis |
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

Repository versions (the source of truth once approved): `docs/decisions.md`, `docs/PRD.md`, `docs/TRD.md`, `docs/build-plan.md`. Claude Doc drafts:


- Site plan: https://claude.ai/artifact/UWeHMXaMcSBdjpmM7LJ69j
- Phase 0 PRD: https://claude.ai/artifact/QhL8Utpo2JajBvPkx8M9EZ
- TRD: https://claude.ai/artifact/25t7LzfDaLAcgMr6v27AKg
