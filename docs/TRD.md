# Phase 0 technical design

**Approved version.** Approved by merging the pull request that added it (28 November 2026 draft). Change it only by pull request, with an entry in `docs/decisions.md`. The build plan is in `docs/build-plan.md`. Draft history, comments and the architecture diagram: the Claude Doc "Senchi Experiences Technical Design and Build Plan: Phase 0" (https://claude.ai/artifact/25t7LzfDaLAcgMr6v27AKg).

## Summary

Phase 0 is one Nuxt application, on one small server with one Postgres database, built in six two-week slices from 30 November 2026, with a launch week ending 28 February 2027. It starts from NuxtLayersStarter, takes its Paystack code from FloatIQ, and adds six site layers. Everything a guest sees is server-rendered first and works on a weak signal. Paystack's server notice, not the browser, is the only thing that confirms a payment.

It implements the Phase 0 PRD (`docs/PRD.md`). The PRD is `docs/PRD.md`.

**Technical decisions** (approved; logged in `docs/decisions.md` as D13):

| # | Decision | Proposal | Why |
| --- | --- | --- | --- |
| T1 | Hosting | One Node service on Railway (EU region) running the site and the background worker; Cloudflare for DNS and caching | Background jobs need a process that stays up. Vercel's free plan is [for non-commercial use only](https://vercel.com/docs/limits/fair-use-guidelines), and Railway's Hobby plan is [US$5 a month including US$5 of usage](https://docs.railway.com/pricing/plans) |
| T2 | Database and files | Supabase Postgres in London with Drizzle; Supabase Storage for photos and partner documents. Free tier during the build, Pro from go-live for daily backups | Already in the starter; one database for bookings and jobs |
| T3 | Background jobs | pg-boss inside the same service | No extra service; jobs live in the same database as bookings. A job wakes its worker, which otherwise asks every 25 seconds (D465) |
| T4 | Guest access | No guest accounts. Booking pages open from a signed link in each message; "find my booking" sends a one-time code to the phone or email on file | Fewest steps for the guest; nothing to remember |
| T5 | Admin login | Better-Auth email and password with a second factor (authenticator app) | Already in the starter; protects client money |
| T6 | Checkout | Paystack's hosted checkout limited to mobile money and card, opened from the site; no card data touches our server | Least code and least risk; FloatIQ's adapter already wraps it |
| T7 | Money | Whole pesewas (integers), Ghana cedis only; every price and policy copied onto the booking when paid | No rounding drift; past bookings never change |
| T8 | Messages | WhatsApp Cloud API direct from Meta for booking messages; Resend for email; a Ghana SMS provider as fallback | The plan's choice; SMS covers guests not on WhatsApp |
| T9 | Offline | Vite PWA module for caching; the itinerary in the browser's IndexedDB; no sync engine in Phase 0 | The host's offline app (PowerSync) is Phase 2 |
| T10 | Images | Nuxt Image served from our own server and cached by Cloudflare | No paid image service needed |

## Architecture

One Nuxt service on Railway serves the pages, runs the booking engine and admin, receives Paystack's notices and runs the background jobs. Everything is stored in one Supabase database. Paystack, WhatsApp and email are outside services the code calls through adapters, so any of them can be swapped without touching the booking engine.

```
Guest's phone ──► Theme pages and guided form ┐
                   Booking engine ◄─────────────┤──► Paystack (checkout, refunds, transfers)
Josh's phone ───► Admin and reports            │◄── Paystack webhook (signed notices)
                   pg-boss worker ──────────────┘──► Messages (WhatsApp, email, SMS)
                   (one Railway service: Nuxt + worker)
                              │
                   Supabase Postgres, London (bookings, catalogue, jobs, files)
Admin monthly CSV ──► Finance ──► Money OS (totals only)
```

Guests pay on Paystack's own checkout page, never on ours. Sentry and PostHog watch errors and the booking funnel; Finance takes the monthly totals into Money OS.

## Base, reuse and repository layout

The repository starts as a copy of NuxtLayersStarter with fresh history, the Stripe and Polar billing removed, and FloatIQ's payment service ported in. Site features are added as Nuxt layers, so each part can be read, tested and replaced on its own.

**Upgrades.** The starter is on Nuxt 4.4.2 and Nuxt UI 4.6; current releases are [Nuxt 4.6.4 and Nuxt UI 4.12](https://nuxt.com/changelog) (November 2026). Better-Auth moves from 1.4 to the current stable release. Upgrade one package at a time with build and tests after each, as site-build-start.md sets out. If an upgrade breaks something that can't be fixed in a day, stay on the working version and log it as a decision.

| Layer | Source | What it does in Phase 0 |
| --- | --- | --- |
| shared, shell | Starter | Design tokens, layout, error pages, i18n scaffolding (English only) |
| auth | Starter | Admin login with a second factor; guest one-time codes |
| dashboard, settings, files, system-maintenance | Starter | Admin frame, site configuration, uploads, health checks |
| inbox | Starter, adapted | The admin "Today" list of things needing action |
| customers | Starter, renamed guests | Guest contacts, consents, export and deletion |
| billing | Starter | **Removed** with its Stripe and Polar packages |
| payments | FloatIQ port | Paystack collections (initialise, verify, webhook, refund) and partner payouts: Paystack, Flutterwave and PawaPay payout adapters behind one interface, switched off by default (D12) |
| themes | New | Theme records, look tokens, theme pages, interest sign-ups |
| catalogue | New | Partners, products, schedule rules, slots, product pages |
| itinerary | New | Guided form, the plan stored on the phone, timeline, price summary |
| booking | New | Pricing, holds, bookings, quotes, policies, refunds, payouts list |
| messaging | New, checking Content-Delivery-Platform first | WhatsApp templates, email, SMS fallback, message log |
| seo | New | Sitemap, structured data, robots.txt, Open Graph images |

**Business data lives as seed files**, not in code or prose: `seeds/themes.json`, `seeds/partners.json`, `seeds/products.json`, `seeds/policies.json`. A seed loader applies them; after go-live the admin screens edit the database and seeds are only for new environments. Rates and policies change by pull request until then, which the docs guard checks.

**Docs in the repository:** `docs/PRD.md`, `docs/TRD.md`, `docs/build-plan.md`, `docs/decisions.md` (append-only), and `CLAUDE.md` telling every Claude Code session to read `docs/decisions.md` first and log any deviation.

## Booking engine

The booking engine is the only code that decides prices, availability and booking state. Every channel (theme pages, guided form, admin, later the concierge and WhatsApp) calls the same server functions, and the server re-checks everything before money moves.

**Pricing.** `quote(itinerary)` returns lines, total, deposit, balance due date, policy and fees, all in pesewas. Each product's guest price is net cost plus markup, grossed up for Paystack's 1.95% and rounded up to the nearest cedi; a commission partner's own price is used as it is, rounded up (D35, `guestPricePesewas()`). The browser's price is never trusted: on submit the server reprices, and if the total changed it shows the new total before payment.

**Availability and holds.** Slots are generated nightly 120 days ahead from schedule rules and exceptions. A stay is checked on every night it covers and needs at least its minimum nights for the arrival day (the product's, or the rule's for that weekday when larger, D47); the quote calls a shorter stay `too_short`. Which stay fits a trip is ranked by `suggestStays()` with points kept in the `stay_suggest.weights` platform setting (D46, D48). A slot's free space is capacity minus booked minus unexpired holds. Instant sales stop at the partner's daily allotment from Schedule A of the partner agreement; beyond it the same slot sells on request. A product's guest policy is refused at save time if it is more generous than its partner's cancellation terms. Placing a hold runs in one database transaction that locks the slot row (`SELECT … FOR UPDATE`), checks space, and inserts the hold with `expires_at`. An expired hold stops counting the moment it expires, so correctness never waits on a job; a sweep job only tidies up. Partner answers, deadlines and the allotment: D80. Built in #35 (D69, `docs/code/34-bookings.md`).

**Idempotency.** The phone creates a UUID for each submission and resends the same one on retry. `bookings.idempotency_key` is unique, so a retry returns the existing booking. Paystack references are `<booking code>-<attempt>`; a payment is applied once per reference, and webhook deliveries are stored with a unique key of event name plus Paystack transaction ID, so repeats are ignored.

**Late payments.** If Paystack confirms after a hold expired, the engine tries to re-take the space. If there is room the booking confirms as normal; if not, it is refunded in full automatically and Josh is told on WhatsApp.

**Booking states**

| State | Meaning | Moves to |
| --- | --- | --- |
| requested | Quote path: the guest asked; nothing held (D81) | quoted, cancelled |
| quoted | Josh sent a quote with a valid-until date; paid straight from here (D81) | confirmed, expired |
| awaiting_payment | Holds placed; Paystack opened | awaiting_partner, confirmed, expired |
| awaiting_partner | Paid; at least one on-request line not yet accepted | confirmed, refunded |
| confirmed | Every line accepted; deposit or full payment received | balance_due, paid, cancelled |
| balance_due | Balance requested on its due date | paid, cancelled |
| paid | Fully paid | completed, cancelled |
| completed | Service delivered; lines go on the payout list | reviewed |
| cancelled, refunded, expired | Ended; refund amount from the policy snapshot | — |

Every state change writes an audit row with who or what caused it.

## Payments

Guests pay through Paystack's hosted checkout in Ghana cedis, by mobile money or card, into 82Brands' Paystack account. The site only marks money as received when Paystack's signed server notice arrives and a server-side verify call agrees on amount, currency and reference.

1. **Initialise.** (`POST /api/bookings/:code/pay`, #36, D72.) The server creates the payment row, then calls Paystack's initialise endpoint with the amount in pesewas, the reference, the guest's email or a generated placeholder, `channels` set to mobile money and card, and the booking code in metadata. The guest goes to the returned checkout link.
2. **Return.** When the browser comes back, the page polls the booking's status from our server. It never marks a booking paid by itself. If the browser drops during a mobile-money prompt, the payment still completes and the guest gets a WhatsApp or SMS confirmation.
3. **Webhook.** One endpoint handles `charge.success`, `refund.processed`, `refund.failed`, the payout events `transfer.success`, `transfer.failed` and `transfer.reversed`, and `charge.dispute.create`, a chargeback (D478). It verifies the new `Paystack-Signature` header (HMAC-SHA512 over the timestamp and the raw body, keyed with the `whsec_` signing secret, rejecting timestamps more than 300 seconds off) and falls back to the [deprecated `X-Paystack-Signature`](https://paystack.com/docs/v2/developer-tools/integration/webhooks) (keyed with the secret key) whenever no signing secret is configured, even if both headers arrive. Paystack only offers the signing secret once it appears in the dashboard; until then `NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET` stays empty. Once a signing secret is set, a failed new signature is rejected and never retried against the legacy one. It stores the event, answers 200 quickly, and hands processing to a job. Paystack retries for up to 72 hours, so repeats are expected and ignored.
4. **Verify.** The job calls Paystack's verify endpoint, checks amount, currency and reference against the payment row, then moves the booking on.
5. **Refunds.** Admin cancellations, partner declines and late-payment clashes call Paystack's refund endpoint for the amount the policy snapshot allows. The booking shows refunded only after `refund.processed`. Cancelling for a guest, line by line with each line's own terms, per payment: D84.
6. **Reconciliation.** A nightly job lists the day's Paystack transactions and flags any that don't match a payment row; one whose notice never came is applied (D82).

**Fees.** Paystack charges [1.95% on Ghana transactions](https://paystack.com/gh/pricing) and settles the next working day; it is built into guest prices. Transfers to mobile money cost GH₵1 each.

**Transfer approval (D25).** Paystack's transfer OTP stays on. A transfer held with status `otp` is approved from System → Payments with the code Paystack texts to the business owner (`POST /api/payments/payouts/finalize` → `/transfer/finalize_transfer`; a new code via `/resend-otp` → `/transfer/resend_otp`). The code is never logged or stored.

**Partner payouts.** In Phase 0 the Monday job builds the payout list, including what the partner agreement owes for late guest cancellations (50% of the net rate at 7 to 13 days, 100% under 7). Josh pays each partner by mobile money himself and records the reference; a monthly statement per partner is generated as a PDF and CSV. FloatIQ's payout code is ported and switched off by default (`NUXT_PAYOUTS_ENABLED`, D12); `POST /api/payments/payouts` (admin only) pays one partner, so the payout list can add a "pay now" button using Paystack transfers. Paystack split payments wait for Phase 3.

**Test before live.** Every path runs in Paystack test mode with its test mobile-money numbers and cards. Live keys go in only in slice 5, after the 82Brands account is activated.

## Messaging

Booking messages go out on WhatsApp as approved utility templates, with an email copy, and SMS only when WhatsApp delivery fails. Every send is a background job, logged against the booking, and retried safely. Built off by default (#43, D299 to D302): `docs/code/58-whatsapp.md`.

| Template | Sent when | To |
| --- | --- | --- |
| booking_received | On-request or quote booking submitted | Guest |
| booking_confirmed | Booking confirmed, with itinerary link | Guest |
| partner_notice, partner_reconfirm | Each instant sale (within minutes; the agreement allows 1 hour) and each on-request ask, with reference, date, time and guests; a reconfirm reminder 24 hours before | Partner (replies go to Josh) |
| quote_ready | Josh sends a quote | Guest |
| balance_due | Balance due date | Guest |
| trip_reminder | 7 and 2 days before, with directions and pickup time | Guest |
| driver_details | 08:00 on the day | Guest |
| booking_refunded | Refund processed | Guest |
| review_request | Day after the trip, with a button to rate it; never after a funeral weekend (D372) | Guest |
| theme_open | An interest-list theme opens | Guest who opted in |
| access_code | "Find my booking" one-time code | Guest |
| needs_attention | Overdue partner answer, payment mismatch, late payment clash (emailed and listed in System → Payments until this template exists, D83) | Josh |

**Cost.** Meta now charges per delivered message. From 1 October 2026 it also charges for utility and service messages sent inside the 24-hour customer-service window, which were free before; conversations that start from a click-to-WhatsApp ad keep their [72-hour free window](https://sleekflow.io/en-us/blog/whatsapp-business-price). Ghana's per-message rates must be checked on [Meta's rate card](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) before go-live; at the plan's volumes this stays a few dollars a month.

**Setup with long lead times.** Meta business verification for 82Brands, a dedicated WhatsApp number, and template approval are started in slice 1, not when the code is ready.

**Reuse.** Content-Delivery-Platform has WhatsApp and email dispatch with workers. Slice 0 checks how far its WhatsApp sending is built; if it is complete, its dispatch code moves into the messaging layer, otherwise the layer calls the Cloud API directly. Resend handles email (receipts, quotes). A Ghana SMS provider (Hubtel or Arkesel) is chosen in slice 4.

## Front end

The guest side is a server-rendered Nuxt site that installs as a PWA. Themes change the look through CSS variables, and the plan survives a lost signal.

**Themes as tokens.** Each theme record holds a small token set: background, surface, ink, accent, accent ink, heading font, body font, corner radius, photo set. The root layout writes them as CSS variables on `<html data-theme="lake-day-out">`, and Nuxt UI and Tailwind read only variables, so one switch re-skins every component. Fonts are self-hosted and capped at two families per theme. Every token pair is checked for WCAG AA contrast when a theme is saved.

**Routes**

| Route | Rendering | Notes |
| --- | --- | --- |
| `/` and `/[theme]` | Server-rendered, cached at the edge for 10 minutes | The pages Google and AI assistants read |
| `/experiences/[product]`, `/partners/[partner]` | Server-rendered, cached | One clean page per thing; schema.org offers |
| `/plan/[theme]` | Client app shell, works offline | The day against the sky, shaped by the guest (D40) |
| `/plan/[theme]/ideas` | Server-rendered first card, decisions on the phone | Keep or skip: build your own from a deck of ideas (#111) |
| `/checkout`, `/booking/[code]` | Server-rendered, never cached | Status comes from the server |
| `/admin/<org>/**` | Client app behind login (D30); old `/<org>/…` addresses redirect here | Not indexed |

**Offline and weak signal.** The Vite PWA module precaches the app shell, theme CSS and fonts. The catalogue (themes, products, next 60 days of slot summaries) is one compressed JSON file cached with stale-while-revalidate and refreshed daily. The itinerary and guided-form answers are saved to IndexedDB on every change. Submissions queue while offline and send when the signal returns, carrying their idempotency key. Chat is not in Phase 0, so nothing on the guest side needs a live connection except checkout.

**Performance budget.** Under 200 KB of JavaScript for the first page; Nuxt Image serves WebP and AVIF sized to the screen; no autoplay video; a low-data switch hides galleries. Playwright checks run on a throttled slow-3G profile in CI.

**Search and AI visibility.** Every theme, product and partner page opens with an answer-first summary, then detail and FAQs. Structured data covers the business, offers with prices and FAQs. The sitemap is generated from published records. `robots.txt` allows Google and the main AI assistants' crawlers and blocks `/admin`, `/checkout` and `/booking`. Interest-list themes have full pages with a sign-up form instead of a booking button.

## Admin, auth, security and data protection

Only admins have accounts. Guests reach their booking through signed links and one-time codes, and all data access goes through server routes, never from the browser to the database.

**Admin.** Better-Auth with email and password plus an authenticator-app second factor. Admin screens are built mobile-first on the starter's dashboard layer and follow the PRD's admin table.

**Platform and tenants (D24).** Two role levels, kept apart:

| Level | Where it lives | Values | Checked by | Opens |
| --- | --- | --- | --- | --- |
| Platform | `user.role` (Better-Auth admin plugin) | `sys-admin` or `user` | `isSystemAdmin()`, `requireSysAdmin()` | System pages, `/api/admin/*`, payment test console, creating organisations |
| Tenant | `member.role` per organisation (organization plugin) | `owner`, `admin`, `member` (the PRD's "helper" is `member`) | `requirePermission()`, `permissions.ts`, RLS helpers `rls.is_org_member/admin/owner` | That organisation's dashboard at `/admin/<slug>` and its rows |

Organisations carry kind flags: `is_platform` (82Brands; created by the bootstrap), `is_host` and `is_partner`; `partnership` links a host to each partner it buys from. Every tenant-owned table gets `organization_id` with RLS policies on membership. The server's admin connection is used only for platform and webhook work. The route middleware refuses a tenant slug the user isn't a member of; platform staff reach a tenant's view by impersonation, which is logged. Sign-up needs a pending invitation unless `NUXT_TENANT_SIGNUP_ENABLED=true`, and only sys-admins create organisations; the rule sits in Better-Auth's user-create hook, so it covers every sign-in method.

**Join history and kind changes (D25).** `organization.joined_as`, `joined_via` and `created_at` are written once at creation (bootstrap, `POST /api/admin/organizations`, Better-Auth's `afterCreateOrganization` hook, or self sign-up). `host_since` and `partner_since` are stamped on the first change, and `setOrgKinds()` audits every change. Partner-to-host requests live in `org_kind_request` (pending, approved, declined) and are decided through `POST /api/admin/organizations/:id/kinds`. `GET /api/org/profile?slug=` gives the dashboard an organisation's kinds, history and the caller's role; the menu uses it.

**Guests.** Each message carries a link with a signed, expiring token for that booking. "Find my booking" takes the booking code and phone or email, then sends a 6-digit code by WhatsApp or email, valid 10 minutes, 5 attempts. Guest records are created by bookings, not by sign-up.

**Security**

- Secrets only in Railway's environment settings; `.env.example` lists names, never values. No secret is printed, logged or committed.
- Postgres row-level security on, with no anonymous access: the server uses its own database role.
- Rate limits on submission, one-time codes, interest sign-ups and the webhook.
- Webhook signature checks; amounts always compared with our own records.
- A content security policy allowing only our domain, Paystack checkout, analytics and error reporting.
- Audit rows for every price, policy, booking and payout change.
- The baseline in `docs/code/16-security-baseline.md` (D27): server-side authorisation on every route, server-refused restricted pages, no secrets through any API, a fail-closed organisation context, security headers, and smoke checks for each.
- Dependabot and `npm audit` in CI; Nuxt security releases applied within a week.

**Data protection.** Guest data is name, phone, optional email, party size, dates and requests. Consents are stored with date and wording version. A privacy page sets out use and retention: booking records kept as long as tax rules require, with personal fields removed after 24 months (a setting, D282) unless the guest books again (proposed; confirm with the accountant). Admin can export or delete a guest's data. Reports and Money OS get totals only. Hosting is in the EU (London for the database), which the Data Protection Commission registration should state.

## Hosting, environments, monitoring and running costs

Running costs come to about GH₵440 to 630 a month from go-live and under GH₵200 a month during the build, paid by 82Brands. That is within the site plan's US$15 to 100 range. All figures are estimates from vendor price pages, converted at about GH₵12.6 to the dollar (the [card rate in mid-November 2026](https://www.modernghana.com/news/1545244/november-17-cedi-sells-at-ghs1235-on-forex-marke.amp)).

**Environments**

| Environment | What runs | Payments |
| --- | --- | --- |
| Local | Nuxt dev server, Postgres in Docker, seed data | Paystack test keys |
| Staging | Railway environment following `develop`, for testers and Josh's walk-throughs (D118, `docs/code/40-staging.md`) | Paystack test keys only |
| Production | Railway environment following `master`, its own Supabase project in London (D132, `docs/code/42-production.md`) | Paystack live keys from go-live; refused anywhere else |

The production service runs the Nuxt server and the pg-boss worker in one process, with a health check Railway restarts on (`/api/health`, which also names the running `version` and `commit` so testers can record the build they tested, #278). Cloudflare sits in front for DNS, TLS and caching of public pages and images. Deploys go out from `master` after CI passes; database migrations run first, written so the old code still works with the new schema.

### Railway deploy checklist

> Added in slice 0 (D15 / D16). These are the exact steps to bring up a new Railway service (staging or production).

**Service settings**

| Setting | Value |
| --- | --- |
| Build command | `npm ci --legacy-peer-deps && npm run build` |
| Start command | `node .output/server/index.mjs` |
| Node version | 22 |
| Health check path | `/api/health` |
| Health check timeout | 30 s |
| Source → Wait for CI | On (D29): deploy only after the checks, including the database migration, pass |

Expected health response: `{"ok":true,"ts":"…","db":true,"worker":true}`

**Environment variables** — set in the Railway service Variables tab:

```
NODE_ENV=production
NUXT_NITRO_PRESET=node-server
PORT=3000

NUXT_APP_URL=https://<railway-domain>
NUXT_PUBLIC_BRAND_NAME=Show Up And Go
NUXT_PUBLIC_BRAND_SHORT=ShowUpGo
NUXT_APP_REPO=nosizejosh/senchi-experiences
# your own email until the brand domain exists (we don't own senchi.com)
NUXT_APP_NOTIFY_EMAIL=<your-email>
NUXT_APP_CONTACT_EMAIL=<your-email>

# generate with: openssl rand -hex 32
NUXT_BETTER_AUTH_SECRET=<32-byte hex>

# remove after first login
NUXT_SUPER_ADMIN_EMAILS=<your-email>
NUXT_SUPER_ADMIN_INITIAL_PASSWORD=<strong-temp-password>

# tenants join by invitation (D24); set true to let businesses sign up themselves
# NUXT_TENANT_SIGNUP_ENABLED=false
# optional: platform organisation (defaults 82Brands / 82brands)
# NUXT_PLATFORM_ORG_NAME=
# NUXT_PLATFORM_ORG_SLUG=

# Supabase → Connect → Direct → Session pooler (NOT "Direct connection": that is IPv6-only
# and Railway can't reach it). Format:
# postgresql://postgres.<project-ref>:<password>@<region>.pooler.supabase.com:5432/postgres
NUXT_DATABASE_URL=<session pooler URI>

# optional — leave unset in Phase 0 (falls back to in-memory)
# NUXT_REDIS_URL=

# use test keys for staging
NUXT_PAYSTACK_SECRET_KEY=sk_test_...
NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET=<from Paystack dashboard>

# partner payouts: off by default; set true on staging only to run the payout test
NUXT_PAYOUTS_ENABLED=false

# database pool sizes (D19); keep small on Supabase's session pooler
NUXT_DB_POOL_MAX=5
NUXT_PGBOSS_POOL_MAX=1        # and one more connection that listens (D465)
NUXT_JOBS_POLL_SECONDS=25     # how often each queue is asked for work when nothing woke it (D465)
NUXT_JOBS_GUEST_POLL_SECONDS=10

# optional until email receipts (slice 3)
NUXT_RESEND_API_KEY=re_...

NUXT_APP_STORAGE=local
```

**Before first deploy**: run `npm run db:migrate` with `NUXT_DATABASE_URL` pointing at the target database. pg-boss creates its own `pgboss` schema on first startup. **Every pull request that adds a file in `supabase/migrations/`** must be applied the same way (D18) until migrations run on deploy.

**After deploy**: register the Paystack webhook at `https://<domain>/api/payments/webhooks/paystack` in Paystack dashboard → Settings → Webhooks (test mode for staging). See `docs/paystack-test-guide.md` for the full staging test run, done from System → Payments in the dashboard (D23). Until slice 3, `initialize` and `verify` are admin-only.

**Monitoring.** Sentry for errors (browser and server), PostHog for the booking funnel and AI-referred visits, an uptime check on the home page and the webhook endpoint, and a daily health message to Josh on WhatsApp: bookings, payments, failures, jobs stuck.

**Backups.** Production starts on Supabase's free plan, which keeps none, so a nightly encrypted export kept outside Supabase (#579) runs from before the first real guest; Supabase Pro's daily backups are added when real bookings become regular, or the database or its egress nears the free plan's limit (D244, D466, replacing Pro from go-live). A night nothing changed is skipped (D466).

**Monthly running costs (estimates)**

| Item | US$ a month | GH₵ a month | Note |
| --- | --- | --- | --- |
| Railway (Hobby) | 5 to 10 | 63 to 126 | [US$5 minimum, includes US$5 usage](https://docs.railway.com/pricing/plans) |
| Supabase | 0 during build; about 25 from go-live | 0; about 315 | Pro for backups; the site plan's figure |
| Cloudflare | 0 | 0 | Free plan |
| Domain | about 1.50 | about 19 | Site plan figure |
| WhatsApp messages | about 2 to 10 | 25 to 126 | Per delivered message; Ghana rate to confirm |
| SMS fallback | about 2 to 4 | 25 to 50 | Only when WhatsApp fails |
| Resend, Sentry, PostHog | 0 | 0 | Free tiers at Phase 0 volume |
| **Total from go-live** | **about 35 to 50** | **about 440 to 630** | Plus Paystack's 1.95% per payment, built into prices |

## Test Lab: paid remote testers (D64)

Built in #279 to #282. Test Lab is platform work, not tenant work: its tables have no `organization_id`, RLS is on with no policy (like `two_factor`), and only server routes read them.

| Table | Holds |
| --- | --- |
| `tester` | User, status (invited, active, paused, ended), devices they own, MoMo name, number and network, agreement date |
| `test_plan` | Name, Claude Doc link |
| `test_case` | Plan, section (A, B, …), number (A1, …), title, standard minutes, access needed (guest, back office, sys-admin) |
| `test_round` | Name, build or pull request, kind (full, regression, spot), dates |
| `test_assignment` | Round, tester, plan, one section, one cell of the device and network matrix |
| `test_report` | Assignment, case, tester, device, model, OS, browser, network, speed, town, build, result, notes, steps, minutes, evidence ids or link, review (pending, accepted or rejected, reason, verified minutes, reviewer), GitHub issue number and whether it opened it |
| `test_evidence` | A screenshot: tester, report, type, bytes (D65) |

- **Access:** `requireTester()` (an active `tester` row and two-step sign-in on) for `/api/lab/*` and `/lab`; `requireSysAdmin()` for `/api/admin/lab/*` and System → Test Lab. A tester reads only their own reports, assignments and pay. Signed-in testers with no organisation land on `/lab`.
- **Evidence (D65):** screenshots shrunk on the phone (1,280 px, 700 KB at most) in `test_evidence` in Postgres, served by `GET /api/lab/evidence/:id` to the tester who sent them and sys-admins only, deleted 60 days after review by default (D282); recording links must be https.
- **GitHub:** accepting a failure calls GitHub's REST API with `NUXT_GITHUB_ISSUES_TOKEN` (fine-grained, this repository only, Issues read and write) and `NUXT_GITHUB_REPO`; labels `bug` and `tester-report`. The token never reaches the browser. Without the token, reports are accepted with no issue or linked to an open one by number.
- **Pay:** rates, caps and the bonus are configuration in System → Test Lab, stored in pesewas; the payout list is computed from accepted reports, never typed.
- **Build stamp:** `GET /api/health` returns `version` and `commit` (#278), which the report form reads.

## Testing and the docs guard

Every pull request must pass the checks below before Josh can merge it. The money paths get the heaviest tests because a bug there costs real cedis.

| Check | Tool | What it covers |
| --- | --- | --- |
| Lint and types | ESLint, `nuxi typecheck` | Every file |
| Unit | Vitest | Pricing and rounding, policy refund maths, slot generation from rules, token contrast |
| Integration | Vitest with a Postgres service container | Holds under concurrent requests (50 parallel holds on a 10-seat slot never oversell), idempotent submit, webhook signature and duplicate delivery, late payment after hold expiry, refund flow |
| End to end | Playwright on a mobile profile | One booking per mode (instant, on request, quote) against Paystack test mode; build an itinerary in airplane mode, then submit when back online |
| Performance | Playwright on slow 3G plus a bundle-size check | First theme page usable within the 200 KB budget |
| Production smoke test | A GitHub Action with Postgres (`smoke.yml`, D21), on pull requests labelled `smoke`, releases and at night (D423) | Migrations apply; the production server starts; health, session checks, admin sign-in, `/` and `/signin` answer 200; the admin lands on `/admin/senchi` and can use the admin API (D22); 100 concurrent session checks give no 5xx; the session survives a server restart and the restart adds no duplicate organisation (D22); payment endpoints refuse signed-out callers and System → Payments loads for the admin (D23); no unhandled errors in the server log |
| Docs guard | A GitHub Action | Fails if a pull request changes `server/database`, `seeds/`, pricing, policies or payments without also changing a file in `docs/` |

A pull-request template asks: "Decision logged in `docs/decisions.md`?", "Which PRD or TRD section does this change?" and which test plan sections are new or changed (for Test Lab rounds, D64). `CLAUDE.md` tells every Claude Code session to read `docs/decisions.md` and the relevant doc before starting, and to add a decision entry in the same pull request if the code must differ from them.

## Sources

Checked 28 November 2026. Prices change; confirm each before committing.

- [Paystack Ghana pricing](https://paystack.com/gh/pricing): 1.95% local, GH₵1 per mobile-money transfer, next-day settlement
- [Paystack webhooks](https://paystack.com/docs/v2/developer-tools/integration/webhooks): Paystack-Signature, retries for 72 hours, duplicates possible
- [Nuxt changelog](https://nuxt.com/changelog): Nuxt 4.6.4 and Nuxt UI 4.12 current in November 2026
- [Better-Auth phone-number plugin](https://better-auth.com/docs/plugins/phone-number) and [email OTP plugin](https://better-auth.com/docs/plugins/email-otp)
- [Pricing on the WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) and [the 1 October 2026 changes](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages/)
- [Vercel fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines): Hobby is non-commercial only
- [Railway pricing plans](https://docs.railway.com/pricing/plans)
- [Cedi rates, 17 November 2026](https://www.modernghana.com/news/1545244/november-17-cedi-sells-at-ghs1235-on-forex-marke.amp)
- Senchi documents: senchi-brief.md, senchi-finance-limits.md, site-build-start.md, [Experiences site plan](https://claude.ai/artifact/UWeHMXaMcSBdjpmM7LJ69j), Phase 0 PRD (`docs/PRD.md`)
