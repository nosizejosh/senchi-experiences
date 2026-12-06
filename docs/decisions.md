# Decisions

Append-only log: date, decision, why, what it replaces. Entries arrive by pull request from the Site chat in the Senchi Retreat project; a decision is approved only when its pull request is merged. Newest at the bottom.

## 2026-11-28 — D1: Brand and domain
- **Decision:** A regional brand that can grow beyond Senchi, with Senchi Retreat as the flagship stay. The brand name, domain, seller name and support number are configuration values. Working name `senchi-experiences` until a shortlist is approved. Avoid "Volta Escape(s)": Volta Escape Resort already trades at Old Akrade-Senchi.
- **Why:** The same site can later sell other properties and regions; the build is not blocked by the name.
- **Replaces:** Open item "Name and domain" in the Experiences site plan.

## 2026-11-28 — D2: Themes at launch
- **Decision:** All ten themes exist as data from day one. Seven are bookable at launch: Lake day-out, Romantic weekend, Team day-out, Anniversary or birthday, Graduation, Funeral weekend, Business trip. Three are interest-list pages (page live, sign-up only): Honeymoon, Wellness reset, Diaspora homecoming. A theme is bookable only when every product in its default bundle has a written partner rate, the partner's terms on file and Josh's in-person test.
- **Why:** Themes are data, so the limit is partners and tested experiences, not code. Interest pages earn search traffic and measure demand before the partners exist.
- **Replaces:** The site plan's suggestion of three Phase 0 themes (Lake day-out, Romantic weekend, Team day-out).

## 2026-11-28 — D3: Launch partners
- **Decision:** The Phase 0 catalogue is built for Dodi World (cruise), Afrikiko Riverfront (riverside food), one resort day pass (Royal Senchi or Volta Hotel), one partner lodge and one driver. Build and Operations signs the terms.
- **Why:** Together they cover every bookable theme's default bundle.
- **Replaces:** Open item "The three Phase 0 themes and five partners" in the site plan.

## 2026-11-28 — D4: Framework and base code
- **Decision:** Nuxt, starting from NuxtLayersStarter with fresh history, Stripe and Polar billing removed, and FloatIQ's payment service ported in as `layers/payments`.
- **Why:** Same stack as the existing code, already layered, current to March 2026; the payments code already has Paystack.
- **Replaces:** Open item "Framework: stay with Nuxt or move to Next.js".

## 2026-11-28 — D5: Team day-out payment in Phase 0
- **Decision:** Team day-outs (and groups above 10) go through a quote. The company pays a 50% deposit through Paystack and the balance 7 days before. No invoicing or credit terms in Phase 0.
- **Why:** Corporate accounts are a Phase 1 feature; this avoids credit risk and invoicing code.
- **Replaces:** The site plan's "Corporate account" policy preset for the Team day-out theme in Phase 0.

## 2026-11-28 — D6: Seller of record
- **Decision:** 82Brands sells on the site and holds the Paystack account until the accountant advises otherwise. The seller's legal name is a configuration value.
- **Why:** The site is an 82Brands venture whose costs come from 82Brands profit (senchi-finance-limits.md), so its commissions and margins land there too.
- **Replaces:** Open item "Which company sells".

## 2026-11-28 — D7: Licence model until GTA answers
- **Decision:** The site sells as the booking agent of licensed operators. Each item names its operator, their licence where one applies, and their terms. Water and tour products never publish without the operator's licence and insurance on file. Build and Operations asks the Ghana Tourism Authority which licence applies.
- **Why:** Lets Phase 0 launch by 28 February 2027 without waiting for a licence decision.
- **Replaces:** Open item "Licence route with the Ghana Tourism Authority" (interim position only).

## 2026-11-28 — D8: Listings follow the partner agreement's rate card
- **Decision:** Every partner product carries the fields of Schedule A in Build and Operations' one-page partner agreement (https://claude.ai/artifact/CGDUncmdyDRuikU9nDT3Zg): what is included and not included, meeting point, duration, minimum and maximum guests, net rate (or public price plus commission %), unit, days and start times, notice needed, and daily slots Senchi may sell without asking. Instant sales stop at that daily allotment; beyond it the slot sells on request. On-request asks use the agreement's confirmation window: 4 hours between 7am and 8pm, otherwise by 10am the next day. Partners receive only name, number of guests and a contact number, and delete it within 30 days. Partners are paid the net rate within 7 days of the service, with a monthly statement.
- **Why:** The site lists exactly what partners signed, so prices, capacity and timings never disagree with the agreement.
- **Replaces:** The PRD's generic partner terms ("confirm-within hours", "lead time").

## 2026-11-28 — D9: Guest cancellation terms never beat the partner's
- **Decision:** No product's guest cancellation terms may be more generous than what its partner's agreement lets us recover. The default is the agreement's scale: when a guest cancels, the partner gets nothing at 14 or more days, 50% of the net rate at 7 to 13 days, and 100% under 7 days or for a no-show. The PRD's Flexible preset becomes a Day trip preset (pay in full; full refund to 14 days, half to 7, none after); a 72-hour full refund is allowed only where that partner's Schedule A row allows it. The proposed Group stay preset becomes one free date change, then the same 14/7 scale. The admin refuses to save a product whose policy breaks this rule.
- **Why:** Otherwise a guest refunded in full 5 days out still leaves 100% of the net rate owed to the partner.
- **Replaces:** The PRD's Flexible preset (full refund up to 72 hours before) as a default, and the first proposal for Group stay.

## 2026-11-28 — D10: The site notifies partners automatically in Phase 0
- **Decision:** The site sends partners one-way WhatsApp notices: each instant sale within minutes (the agreement allows 1 hour), each on-request ask with its reference, date, time and guests, and a reconfirm reminder 24 hours before. Partners reply to Josh, who records accept or decline in admin. Tap-to-confirm buttons stay in Phase 1.
- **Why:** The agreement's 1-hour notice and 24-hour reconfirmation can't depend on Josh being free during his working day.
- **Replaces:** The PRD's Phase 0 plan for Josh to forward every partner message by hand.

## 2026-11-28 — D11: Partner payout code not ported yet
- **Decision:** The first Claude Code session ported only Paystack guest collections (checkout, verify, webhook, refunds) into `layers/payments`. FloatIQ's transfer (payout) code and its Flutterwave and PawaPay adapters were not brought over. Phase 0 payouts stay manual, as planned: Josh pays partners by mobile money from the weekly payout list. When Phase 1 adds a "pay now" button, port the transfer adapter from FloatIQ (nosizejosh/eezifloat_backend) behind the same payments interface.
- **Why:** Nothing in Phase 0 calls transfers, and leaving them out keeps the payments layer smaller to review.
- **Replaces:** The technical design's statement that the transfer code and the other adapters are kept in the layer, switched off.

## 2026-11-28 — D12: Partner payout code ported now, switched off by default
- **Decision:** FloatIQ's payout service is ported into `layers/payments/server/services/payouts`: the PayoutAdapter interface, Paystack, Flutterwave and PawaPay adapters, and per-country gateway routing (Ghana → Paystack by default; overrides `NUXT_PAYOUT_GATEWAY_GH` and `NUXT_PAYOUT_GATEWAY_DEFAULT`). Amounts are integer pesewas throughout; keys come from runtime config and are never logged. A master switch `NUXT_PAYOUTS_ENABLED` (default false) stops any provider call. `POST /api/payments/payouts` (admin only) registers a partner's mobile-money number and pays them, with an audit entry and a GH₵20,000 cap per payout. The Paystack webhook now accepts `transfer.success`, `transfer.failed` and `transfer.reversed`. Phase 0 still pays partners by hand from the weekly payout list in production unless Josh switches payouts on.
- **Why:** Josh wants to test collections, refunds and payouts together in Paystack test mode, and the payout list in slice 4 can then offer a "pay now" button without another port.
- **Replaces:** D11 (payout code not ported yet).

## 2026-11-28 — D13: Technical design T1 to T10
- **Decision:** The technical choices in `docs/TRD.md` are approved: T1 one Node service on Railway (EU) running the site and the pg-boss worker, Cloudflare for DNS and caching; T2 Supabase Postgres in London with Drizzle, Supabase Storage, free tier during the build and Pro from go-live; T3 pg-boss jobs in Postgres inside the same service; T4 no guest accounts (signed links and one-time codes); T5 admin login with Better-Auth and a second factor; T6 Paystack hosted checkout, mobile money and card only; T7 integer pesewas, Ghana cedis only, prices and policies snapshotted on the booking; T8 WhatsApp Cloud API direct, Resend for email, a Ghana SMS provider as fallback; T9 Vite PWA caching and the itinerary in IndexedDB, no sync engine in Phase 0; T10 Nuxt Image from our server, cached by Cloudflare.
- **Why:** One small service and one database keep running costs to about GH₵440 to 630 a month from go-live (estimate) and keep payments and bookings in one transaction boundary.
- **Replaces:** The "technical decisions to approve" list in the technical design draft.

## 2026-11-28 — D14: Team quote and Group stay presets; PRD, TRD and build plan approved
- **Decision:** Team quote: 50% deposit, balance 7 days before; full refund to 14 days, half to 7, none after. Group stay (funeral weekends): 50% deposit, balance 2 days before arrival; one free date change, otherwise full refund to 14 days, half to 7, none after. `docs/PRD.md`, `docs/TRD.md` and `docs/build-plan.md` replace their placeholders and are the approved versions; the Claude Docs become draft history. Targets marked "Proposed" in the PRD's success measures stay as starting baselines to revise after the first month.
- **Why:** Both presets follow the partner agreement's cancellation scale (D9). Slice 1 needs approved docs to build the schema and catalogue.
- **Replaces:** The PRD's "Proposed: confirm" status on the two presets, and the placeholder docs.

## 2026-11-28 — D15: CDP WhatsApp is Twilio-only; layers/messaging uses Meta Cloud API directly
- **Decision:** The Content-Delivery-Platform's WhatsApp sending is Twilio-only (`TwilioWhatsAppChannel.ts`) with no HSM template support. Its delivery-status webhook handler has a known signature-verification bug. Its worker is BullMQ + Redis, not pg-boss + Postgres. None of this transfers cleanly. `layers/messaging` will call the WhatsApp Cloud API (Meta) directly, as T8 specifies. Code may be copied from CDP where useful, but the site never depends on CDP running (Josh, 28 Nov).
- **Why:** HSM templates are required for every outbound booking message (guests who haven't messaged us in the past 24 hours); Twilio's session-message path cannot send them. Building directly against Meta also removes the Twilio account dependency.
- **Replaces:** The TRD's "Reuse" note under Messaging ("if it is complete, its dispatch code moves into the messaging layer").

## 2026-11-28 — D16: Redis is session cache only; pg-boss runs on Postgres
- **Decision:** `NUXT_REDIS_URL` is used only for session caching (ioredis). pg-boss uses `NUXT_DATABASE_URL` (Postgres) and creates its own `pgboss` schema. Redis is optional and falls back to in-memory when not set.
- **Why:** CLAUDE.md's config table incorrectly labelled Redis as the pg-boss job queue. This corrects that. Postgres-backed jobs mean one fewer required service for staging and local dev.
- **Replaces:** The incorrect description "Redis (pg-boss jobs)" in CLAUDE.md.

## 2026-11-28 — D17: Admin role is sys-admin; email optional at startup; Node 22
- **Decision:** The admin role is `sys-admin`, as `server/plugins/bootstrap.ts` and the System Maintenance pages already set it. All server-side admin checks go through `server/utils/isSystemAdmin.ts` (which also accepts the legacy `admin`), replacing checks for `admin` that no user ever had (payouts, admin users, audit logs, database stats, file deletion). The Resend email client is created on first use and only when `NUXT_RESEND_API_KEY` is set; without it, sends return an error result and the server still starts. Node is pinned to 22 (`engines` and `.nvmrc`), matching CI.
- **Why:** The first staging deploy crashed at startup because the starter created the Resend client with no key, and Railway picked Node 26 while CI tests on 22. The role mismatch would have returned 403 to Josh on the payout test and the admin routes.
- **Replaces:** The starter's eager Resend client and its `role === 'admin'` checks.

## 2026-11-28 — D18: Better-Auth 1.7 schema migration; app URL read at start-up
- **Decision:** Migration `0007_jwks_alg_crv` adds the `alg` and `crv` columns Better-Auth 1.7's jwt plugin needs on `jwks`. It also drops the starter's billing leftovers (`subscription` table, `user.stripe_customer_id`, `user.polar_customer_id`), which the schema no longer has since billing was removed; they hold no data. `server/utils/auth.ts` falls back to `NUXT_APP_URL` (or `BETTER_AUTH_URL`) at start-up when the build-time value is empty. Until migrations run automatically on deploy, any pull request that adds a migration is applied with `npm run db:migrate` (pointing at the target database) before or right after its deploy.
- **Why:** The Better-Auth upgrade in slice 0 didn't regenerate its schema, so every session check on staging failed with "Drizzle schema mismatch" and the first admin was never created. The base URL was empty because runtime config is fixed at build time.
- **Replaces:** Nothing; corrects the slice 0 upgrade.

## 2026-11-28 — D19: Small database pools for the Supabase session pooler
- **Decision:** The app's Postgres pool defaults to 5 connections (`NUXT_DB_POOL_MAX`), with a 10-second connection timeout and an error handler so a dropped idle connection is logged instead of crashing the server. pg-boss uses its own pool of 2 (`NUXT_PGBOSS_POOL_MAX`). Raise these only together with the Supabase plan's pooler size.
- **Why:** The starter's pool allowed 90 connections. On staging, a burst of session checks asked Supabase's session pooler for more connections than it gives, requests queued for about 16 seconds, and the process died ("connection closed unexpectedly", then 502 on /signin).
- **Replaces:** The starter's `max: 90` pool with no error handler.

## 2026-11-28 — D20: One shared database pool and auth instance unless on Cloudflare
- **Decision:** `isNodeServer()` in `server/utils/runtimeConfig.ts` decides whether to share one Postgres pool, one admin database client, one Better-Auth instance and the Redis client. It returns true unless the preset is a Cloudflare one. It replaces six checks of `runtimeConfig.preset == 'node-server'` in `auth.ts`, `db.ts`, `db-admin.ts` and `drivers.ts`.
- **Why:** `runtimeConfig.preset` is fixed at build time and was empty on Railway, so every request created a new database pool and a new auth instance and never closed them. Connections piled up in Supabase's session pooler, `get-session` hung for 15 to 20 seconds and the process died (502 on / and /signin), even after the pool limits in D19.
- **Replaces:** The starter's build-time preset checks.

## 2026-11-28 — D21: In-memory auth rate limiting; production smoke test in CI
- **Decision:** Better-Auth's rate limiting uses in-memory counters (`rateLimit.storage: 'memory'`), and client IPs are read from `x-real-ip`, then `x-forwarded-for`. A new GitHub Action, `.github/workflows/smoke.yml`, runs on every pull request and push to `master`. It starts Postgres, applies the migrations, builds and starts the production server, then checks health, signed-out and signed-in session checks, admin sign-in, the `/` and `/signin` pages, and a burst of 100 concurrent session checks with no 5xx allowed. It fails on any unhandled error in the server log.
- **Why:** Better-Auth 1.7 moves rate-limit counters into `secondaryStorage` whenever one is configured, and that requires an atomic `increment()` the starter's cache client doesn't have. Every `/api/auth` call returned 500, the browser's session client retried in a tight loop, and the flood brought staging down. Unit tests and the build passed throughout; only running the real server against a real database showed it, so CI now does that.
- **Replaces:** Better-Auth's default of secondary-storage rate limiting when a secondary storage is set.

## 2026-11-28 — D22: Operator organisation at start-up; sessions kept in Postgres; sys-admin trusted by the admin plugin
- **Decision:** On every start, the bootstrap makes sure the operator organisation exists (default "Senchi Experiences", slug `senchi`; overridable with `NUXT_BOOTSTRAP_ORG_NAME` and `NUXT_BOOTSTRAP_ORG_SLUG`) and that every address in `NUXT_SUPER_ADMIN_EMAILS` is its owner. Sessions are stored in Postgres (`session.storeSessionInDatabase: true`), with the cache in front. Migration 0008 adds `session.impersonated_by`, which the admin plugin needs once sessions are written to the database. Better-Auth's admin plugin defines the `sys-admin` role with admin permissions and trusts both `sys-admin` and `admin`. The smoke test now also checks that the admin lands on `/senchi`, can use the admin API, and is still signed in after a server restart, and that a restart creates no duplicate organisation.
- **Why:** On staging, sign-in succeeded but led nowhere. The starter sends a signed-in user to their organisation's dashboard, and the bootstrap admin had none, so `/` and `/signin` bounced between each other. Reproducing it showed three more problems: sessions lived only in the in-memory cache, so every redeploy signed everyone out; the session table lacked a column the admin plugin needs; and the admin plugin refused the `sys-admin` role from D17, so the system pages' user and role tools returned 403.
- **Replaces:** Bootstrap creating the admin user only; sessions held only in secondary storage; the admin plugin's default of trusting only the `admin` role.

## 2026-11-29 — D23: Payment endpoints admin-only until slice 3; Paystack test console in the dashboard
- **Decision:** `POST /api/payments/initialize` and `GET /api/payments/verify/:ref` require a signed-in sys-admin until slice 3 adds guest checkout started from a booking, with the amount computed on the server. New admin-only endpoints: `POST /api/payments/refunds` (full or partial refund of a successful payment) and `GET /api/payments/events` (the last 25 processed Paystack webhook events). The dashboard gets **System → Payments** to run checkout, result, refund, payout and webhook checks from the browser; it replaces the starter's Subscriptions page, whose table was dropped in D18. Paystack refusals reach the admin as a 502 carrying Paystack's own message. Webhook idempotency records keep only reference, amount, currency and status, never the customer's email, phone or card details. `docs/paystack-test-guide.md` is rewritten around the console. `docs/learnings.md` is added as the record of what tripped us and how it is now caught.
- **Why:** Initialize and verify were open to anyone with any amount, which let a stranger create Paystack checkouts under our merchant account. The curl-based test guide did not work on Josh's Windows machine (PowerShell, and WSL with no network). Storing full event payloads would have kept guest contact details we don't need (PRD privacy rules).
- **Replaces:** Public initialize and verify endpoints from the starter; the bash test guide; full webhook payloads in `processed_webhook`; the Subscriptions page.

## 2026-11-29 — D24: One platform, many tenants: 82Brands, hosts and partners as organisations
- **Decision:** The code, the engine, the back office and the guest site (the PWA) are one app owned by 82Brands, which stays the seller of record (D6). Three kinds of organisation share it:
  - the **platform** (82Brands, `is_platform`), home of the sys-admins;
  - **hosts** (tenants that sell stays and packages, `is_host`; Senchi Retreat is the first);
  - **partners** (`is_partner`; Dodi World and the other launch partners), linked to the hosts they supply through a `partnership` record.

  One business can be both host and partner, so a partner becomes a tenant without moving data.

  Two separate role levels:
  - the **platform role** on the user, `sys-admin` only (the starter's `admin` user role is dropped), opening System and the admin APIs;
  - **tenant roles** on the membership, owner, admin or member, checked per organisation in the server and by database rules.

  Every business record from slice 1 on (partners' agreements, products, schedules, slots, bookings, payouts) carries the organisation it belongs to, protected by row-level security; themes and policy presets are platform-wide. Phase 0 builds the screens for one host (Senchi Retreat) and no partner logins (the PRD's "only admins have accounts" still holds); the model doesn't need to change for more.

  **Tenants join by invitation from 82Brands.** Sign-up needs a pending invitation, and only sys-admins create organisations. The Railway variable `NUXT_TENANT_SIGNUP_ENABLED=true` opens self sign-up (a business creates its own tenant) with no code change.

  The bootstrap now ensures the platform organisation (`82brands`, "82Brands", overridable with `NUXT_PLATFORM_ORG_NAME` and `NUXT_PLATFORM_ORG_SLUG`) with super-admins as owners. Migration 0009 adds the organisation kinds and `partnership`, and turns D22's `senchi` organisation into the Senchi Retreat host.
- **Why:** Josh confirmed (29 Nov) that the platform and app belong to 82Brands, that other businesses will join as tenants or as partners to a tenant, and that a partner such as Dodi World may later become a tenant itself. A test with a second business showed the starter already separates the platform role from tenant roles (403 on every platform route; other tenants' dashboards refused). It also showed four gaps:
  - D22 had merged the platform and the first tenant into one organisation;
  - anyone could sign up and create tenants;
  - nothing marked hosts or partners;
  - the Phase 0 data model belonged to a single business.

  Adding tenant ownership while slice 1 creates the tables costs an estimated 2 to 4 days; adding it after go-live would mean migrating live bookings.
- **Replaces:** D22's single "Senchi Experiences" operator organisation; open sign-up and self-serve organisation creation; the platform `admin` user role (D17); the single-business data model in the PRD.

## 2026-11-29 — D25: Join history on every organisation; partners can ask to become hosts; one login, menus by organisation; payout OTP approval
- **Decision:**
  - **How each organisation joined is recorded and never changed.** `joined_as` (platform, host or partner) and `joined_via` (bootstrap, platform = added by 82Brands, self_signup) are set at creation, with `created_at` as the date. Becoming a host or partner later sets `host_since` or `partner_since` and writes an audit entry (`kind_changed`). Migration 0010 adds these and backfills existing organisations.
  - **A partner can ask to become a host** (a full tenant). Its owner or an admin uses a "Become a host" card in Settings → Organizations; the request (`org_kind_request`) waits for 82Brands in **System → Organisations**, which also lists every organisation with its kinds and join history, adds hosts and partners, and invites their owner. Requests are approved at once when `NUXT_TENANT_SIGNUP_ENABLED=true`, so opening self-service stays a switch, not code.
  - **One login per person.** A person signs in once and sees the organisations they belong to; the menu and pages follow the organisation in the URL and their role in it. System appears only in the platform organisation for sys-admins; host tools only in hosts; partner-only organisations get Home and Settings until partner screens exist. The "create organisation" options are shown only to sys-admins (or when self sign-up is on).
  - **Payout OTP approval end to end.** When Paystack holds a transfer for an OTP (status `otp`), System → Payments shows a code box. `POST /api/payments/payouts/finalize` approves it (`/transfer/finalize_transfer`), and `POST /api/payments/payouts/resend-otp` asks for a new code. Both are sys-admin only; the code is never logged or stored, and each attempt is audited. Paystack's transfer approval stays on: every payout of client money needs the code sent to the business owner's phone.
- **Why:** Josh asked (29 Nov) for a clear record of what each organisation signed up as, a simple way for a partner to become a full tenant, one login rather than separate logins per organisation type, and the OTP he received for the test payout to work end to end instead of being switched off.
- **Replaces:** D24's flags-only record; the starter's "Create new org", "Create team" and "Manage teams" menu items (create now in System → Organisations; teams were never built); the guide's advice to turn off transfer OTP.

## 2026-11-29 — D26: Work is tracked in GitHub Issues
- **Decision:** What is promised, its status, deferred items, open bugs and outside tasks live in **GitHub Issues** on this repository:
  - one issue per item;
  - a milestone per slice, with the build plan's dates, plus Phase 1 to 3 for deferred work;
  - labels for type (`feature`, `bug`, `chore`), area (`area:*`) and who acts (`josh`, `other-dept`, `needs-decision`, `blocked`, `later`).

  Every pull request names the issue it closes ("Closes #n"). A bug found in testing becomes an issue with the `bug` label before it is fixed. `build-plan.md` stays the plan; the milestones show progress against it. The first 52 issues (#17 to #68) were created from the build plan, the PRD's out-of-scope and open-items tables, and the known bugs.
- **Why:** Josh asked (29 Nov) which file tracks what is promised, its status and the bugs. None did: the decisions log, the build plan and `learnings.md` record decisions, plans and fixed bugs, not live status. Issues close automatically from pull requests, so the status stays current without anyone editing a file.
- **Replaces:** Nothing; status was previously only in chat.

## 2026-11-29 — D27: Security baseline; System pages enforced on the server; Google-only social sign-in; documentation structure
- **Decision:** The rules in `docs/code/16-security-baseline.md` are the baseline every pull request keeps:
  - server-side authorisation first in every API route;
  - an allow-list for the generic admin data routes, never secrets;
  - restricted pages refused by the server;
  - the organisation in the URL is the one acted on;
  - fail closed;
  - no debug endpoints in production;
  - no personal data in logs;
  - security headers;
  - trusted origins limited to the app.

  The fixes in this decision:
  - **Admin data routes:** `/api/admin/list` and `/api/admin/count` now need a sys-admin and serve only `user`, `organization`, `member`, `invitation`, `auditLog` and `file`.
  - **System pages:** `/<slug>/system/**` returns 404 to anyone but a sys-admin, and redirects a sys-admin to the platform organisation's address, enforced in `server/middleware/1.org-context.ts` as well as in the route middleware.
  - **Organisation context:** the session's active organisation follows the URL; the route middleware fails closed.
  - **Endpoints:** `/api/test-rls` is removed; the auth API reference runs only in development (decided at run time); `/api/org/check-email` answers only while self sign-up is on.
  - **Logs, headers, origins:** the access log drops query strings; security headers are on every response; `localhost` is trusted only in development.
  - **Sign-in:** social sign-in is **Google only**, shown only when `NUXT_GOOGLE_CLIENT_ID` and `NUXT_GOOGLE_CLIENT_SECRET` are set, and new Google accounts pass the same invitation rule (D24). A sys-admin creating a user in System → Users also passes it.
  - **Smoke test:** it now checks signed-out access to data, secrets for a sys-admin, a plain user on System pages, and the headers.
  - **Documentation:** `docs/README.md` indexes it all; `docs/manual/` explains each flow for users and agents; `docs/code/15` to `17` cover the platform model, security and payments for developers. A pull request that changes a flow updates its manual page.
- **Why:** On 29 Nov Josh opened `/senchi/system/payments` and saw the payments console. He was signed in as the sys-admin, but System should exist only under 82Brands, and pages were refused only in the browser. The audit he asked for then found something critical: the starter's generic admin routes answered **signed-out** requests for any table, including sign-in tokens, password hashes and signing keys, on the live staging site. Josh also asked for Google sign-in without GitHub, and for written documentation of the flows instead of chat explanations.
- **Replaces:** The starter's unauthenticated admin list/count routes; browser-only System guards; the starter's fail-open organisation check; GitHub sign-in; `/api/test-rls`.

## 2026-11-29 — D28: Git flow with micro commits and merge commits
- **Decision:** The repository follows git flow, matching Josh's Sourcetree git-flow set-up (`docs/code/18-git-flow.md`):
  - `master` holds releases only, tagged `vX.Y.Z` (`0.x` until go-live, `1.0.0` at launch);
  - `develop` collects finished features;
  - work happens on `feature/<issue>-<name>` branches from `develop`;
  - releases go through `release/X.Y.Z` and urgent fixes through `hotfix/X.Y.Z`, both merged into `master` and back into `develop`.

  Commits are small and single-purpose, and each builds and passes the tests. Pull requests are merged with **"Create a merge commit"**, never squashed or rebased, so the commit history is kept. CI runs on pull requests and pushes to both `develop` and `master`. Until go-live the one Railway environment is staging and follows `develop`, so finished features can be tested at once; at go-live a production environment follows `master`.
- **Why:** Josh asked (29 Nov) for proper git flow instead of squash-merging everything into `master`, and for sensible micro commits. Squashing had collapsed each change into one commit, losing the steps and the reasons.
- **Replaces:** Squash-merging every pull request into `master` (D2 to D27 era); Railway following `master` (until go-live).

## 2026-11-29 — D29: The git flow runs itself; Josh reviews and merges
- **Decision:** Routine git work is automated so Josh only reviews and merges pull requests on GitHub. The Site chat's GitHub access cannot merge, tag, publish releases or change settings, so those are Josh's clicks or GitHub Actions:
  - **Migrations** apply to Supabase from GitHub Actions whenever `develop` changes (`migrate.yml`, repository secret `SUPABASE_DATABASE_URL`). Railway's "Wait for CI" holds each deploy until the checks pass, so code never starts before its tables exist. Nobody runs `npm run db:migrate` by hand.
  - **The migration guard** fails a pull request whose migration drops, renames, retypes or truncates anything, unless Josh adds the label `destructive-migration-approved`.
  - **Releases:** the Site chat opens `release/X.Y.Z` → `master`; when Josh merges it, `release.yml` tags `vX.Y.Z`, publishes the GitHub release from `docs/releases.md` and merges `master` back into `develop` (or opens a pull request if that conflicts).
  - **Repository settings (Josh, once):** `develop` is the default branch, so "Closes #n" closes issues when a feature merges; only merge commits are allowed; merged branches delete themselves.
  - **Branch clean-up:** `branch-cleanup.yml`, run by hand, deletes branches already merged and without an open pull request.
  - Sourcetree is optional: Josh needs it only to look at history or work locally.
- **Why:** Josh asked (29 Nov) for a smoother way to work. A check found issues not closing (the default branch was `master` while pull requests go to `develop`), the 0.1.0 tag and back-merge never done, 26 stale branches, and squash merges still possible. Running migrations by hand from PowerShell meant handling the database URL on his machine.
- **Replaces:** CLAUDE.md rule 6's "run `npm run db:migrate` against Supabase before merging", and the manual tag-and-back-merge steps in `docs/code/18-git-flow.md` (D28). The rest of D28 stands.

## 2026-11-29 — D30: The back office lives under /admin; guests get the short addresses
- **Decision:** Back-office pages move from `/<org>/…` to `/admin/<org>/…`, for example `/admin/senchi/settings` and `/admin/82brands/system/themes`. Guest pages own the top-level addresses: `/` for the home page, `/<theme>` such as `/romantic-weekend`, then `/experiences/…`, `/partners/…`, `/plan/…`, `/checkout` and `/booking/…` (TRD routes). An old back-office address redirects to its `/admin` form, so bookmarks keep working, unless a theme has taken that slug. Organisation slugs may not be `admin` or another guest route name.
- **Why:** Theme pages and organisation dashboards both wanted `/<slug>`. Short theme addresses are what guests share and search engines rank, and the TRD already placed the back office under `/admin/**`. Josh chose this on 29 November.
- **Replaces:** The starter's `/<org-slug>` dashboard addresses.

## 2026-11-29 — D31: Group trips: plan together, share, split the bill
- **Decision:** The site aims to be the default way for friends, families and small teams to plan a trip together and split the bill. Group trips are a Phase 1 headline (March to June 2027): a shared plan that people join by link or WhatsApp and edit or vote on; a roster with each person's choices; split payment, where each person pays their own share by mobile money or card through their own Paystack link (`<booking>-P<n>-<attempt>`), the booking confirms when the required amount is paid before the holds expire, and the organiser can cover anyone who hasn't paid; a payment tracker with WhatsApp reminders and a receipt per payer; and team budgets for small companies. Phase 0 lays the groundwork so none of this needs a rebuild: a booking can take several payments, each naming its payer (#104, slice 3), and plans can be shared (#96). Phase 0 itself still takes one payer per booking. Epic #98, with parts #99 to #103.
- **Why:** Josh asked (29 November). Most Senchi occasions are group occasions: team day-outs, graduations, birthdays and funerals. Collecting money from a group is the hardest part of organising one in Ghana today, and mobile money makes paying a share easy.
- **Replaces:** Nothing; adds to the Phase 1 list in the PRD. The rules stay: the server computes every share, the browser never marks anything paid, and payers' details follow the same data rules as guests.

## 2026-11-30 — D32: Before booking opens, every theme page collects sign-ups
- **Decision:** Until `NUXT_PUBLIC_BOOKING_OPEN=true`, all ten theme pages show "Booking opens in February 2027" and the "tell me when" form (consent required, offers separate and unticked), not a booking button. Interest-list themes keep the form after booking opens. The home page `/` is the public guest site for everyone; signing in lands on `/admin` (D30).
- **Why:** The site can collect leads from WhatsApp ads and search now, three months before guests can pay, without promising anything it can't deliver. The switch opens booking without a code change.
- **Replaces:** The PRD's assumption that bookable theme pages always show a booking button; it still holds once booking opens.

## 2026-11-30 — D33: The guest experience aims to beat Airbnb for experiences
- **Decision:** The goal is the world's best platform for experiences, with rooms coming in as part of experiences. The guest site is conversational and voice-ready, fun and engaging, with the booking engine working in the background. v1 pages (#26) are the baseline, not the finish. Before slice 2 builds the planner, a design sprint (#110) shows concept screens on a Claude Design canvas for Josh to choose from. The planner is a conversation (#111), not a plain form. Quality gates in CI (#115) hold performance and accessibility while the design gets richer. Epic #109; PRD "Experience north star".
- **Why:** Josh (30 November): "not a boring simple site but fun, engaging and keeping with the times of speech and conversational forms… we need to beat the likes of Airbnb." Experiences are where Airbnb is weakest in Ghana, and occasions with groups are where the site can be distinctive.
- **Replaces:** The PRD's plain "guided form" for slice 2, which becomes the conversational planner; the form remains the fallback. Phase 0 still ships on 28 February: anything that would move that date (the AI-described trip, rich video) is a stretch goal or Phase 1, and the build plan's risks say what gets cut first.

## 2026-11-30 — D34: Agent-ready: found by AI assistants, bookable by AI agents
- **Decision:** The site is built for AI assistants and agents as well as people, in layers:
  1. **GEO, Phase 0:** JSON-LD on every page, `llms.txt` and `llms-full.txt` generated from published records, AI crawlers named and allowed in `robots.txt`, answer-first pages (#117).
  2. **Open read API with an OpenAPI spec, slice 2** (#118).
  3. **Agent booking path, slice 3:** the agent quotes and holds, and the human pays or approves through a Paystack payment link (#119). This works with any agent today.
  4. **MCP server, Phase 1** (#120).
  5. **Agent-payment protocols** (ACP from OpenAI and Stripe, AP2 and UCP from Google) once they support Paystack or Ghana mobile money (#121, checked quarterly).

  Measured from the start (#122). Rules: the server prices everything, a human pays or approves every payment, and agents see no guest data beyond their own booking. Epic #116; PRD "Agents and AI discovery".
- **Why:** Josh (30 November): "AI agents should be able to find us (GEO) and book experiences easily for their humans." AI assistants are becoming a main route to travel decisions. Structured data is the part of GEO with clear evidence; `llms.txt` costs little but its benefit is unproven. Most travel MCP servers in 2026 only search, so a bookable one stands out.
- **Replaces:** The PRD's "booking by AI agents: Phase 3". Agent booking now starts in slice 3 through payment links.

## 2026-11-30 — D35: How a guest unit price is worked out
- **Decision:** One function, `guestPricePesewas()` in `layers/catalogue/shared/utils/pricing.ts`, works out every guest unit price; the catalogue admin saves its result, and the slice 2 engine builds on it.
  - **Net-rate partners:** the net rate plus our markup (15% by default, editable per product), divided by (1 − 0.0195) so that Paystack's 1.95% comes out of the guest price and not our margin, then rounded up to the next whole cedi. For example, GH₵350 net gives GH₵411, and the GH₵1,200 Accra transfer gives GH₵1,408.
  - **Commission partners:** the partner's own public price, rounded up to the cedi; our commission and the fee come out of the partner's share.
  - The admin also sees what we keep per unit after the partner and the fee. Guests never see the net rate.
- **Why:** The TRD says "net cost plus markup … rounded up to the nearest cedi" and "the fee is built into guest prices", but not in what order. Grossing up before rounding is the only order that never loses money on the fee. Paystack's Ghana fee is still 1.95% on cards and mobile money (checked 30 November 2026).
- **Replaces:** Nothing; makes the TRD's pricing rule exact. If Paystack's fee changes, change `PAYSTACK_FEE_GH` and the TRD together.

## 2026-11-30 — D36: Direction C for the guest app, a buddy voice, and an interim design system
- **Decision:** The v2 guest app follows Direction C, "Talk first, made warm", from the concept canvas (#110):
  - a talk-first home that asks "Escaping or celebrating?";
  - the screen re-skinning to the occasion as the guest answers, with what they say shown as editable chips;
  - the plan as a stack of tickets (from Direction B), with group votes and shares;
  - an invite page where friends pay their own share.

  The look follows Airbnb's principles with our own palette. Bright colours (sun, mango, lagoon, hibiscus) are fills only, and main buttons are ember or the occasion's deep accent, both AA with white text. The guide speaks as "I", like a travel buddy, and never as "we".

  An interim design system (https://claude.ai/artifact/Lmcg6tGJW6YrP8Zv8zjBt5) holds the tokens, with three modes (guest, back office, partner), the rules for host and occasion overrides, the voice, and the first five components. Code adopts it in #139.
- **Why:** Josh (30 November): "I am very happy with C", "just tell me, not us… this should feel like a travel and experiences buddy", and "we should now have [a design system] that adjusts for end users vs backend vs partners and tenants." The platform's name and logo are still open (#21), but nothing else blocks the system. Token names stay fixed so the brand can replace the values later.
- **Replaces:** The current default look in `themeSkin.ts` (Outfit and Inter, blue accent) once #139 lands. The PRD's "guided form" wording for the planner was already replaced by D33.

## 2026-11-30 — D37: Differentiators roadmap: trust, local languages, live trips, memories, then AR and VR
- **Decision:** Eleven differentiators are planned and scoped under epic #127 (PRD "Differentiators"):
  - **Phase 1:** trust layer (#136), Ghanaian-language voice (#130), near you anywhere with a plan-from-abroad mode (#131), surprise mode (#134), weather-aware plans (#135), trip companion (#132) and the shared memories album (#133).
  - **Phase 2:** the AR treasure trail on one pilot route (#128), sharing AR clips (#129), VR previews (#137) and the memories story.
  - **Phase 3:** guides and creators (#138).

  The AR trail starts with camera, GPS and compass markers that work on any phone, and full WebXR on Android. Precise iPhone AR waits for a native app shell, to be decided after the pilot. Outside costs are quoted before each phase and paid from 82Brands profit.
- **Why:** Josh (30 November): "we will have location aware implementation and even add VR/AR later. we going all out! … any other differentiators?" The order puts first what helps guests trust, book and come back, all cheap to build. The expensive, content-heavy features (AR, VR, creators) come once Phase 0 has proven demand.
- **Constraints checked on 30 November 2026:**
  - iPhone browsers have no WebXR AR.
  - 8th Wall's hosted WebAR service closed in February 2026.
  - Khaya AI offers speech recognition for Twi, Ga, Ewe and Fante, but accuracy on mixed Twi–English is still rough, so voice answers are always shown back to confirm.
- **Replaces:** Nothing. The Phase 0 scope and the 28 February date are unchanged.

## 2026-11-30 — D38: Guests see the platform brand; a host's own brand is a paid add-on
- **Decision:** The guest brand is the platform's, on every page, for every host, by default. A host can pay a little extra to show its own brand on its own storefront pages: logo, accent, heading font and radius on its catalogue and the occasion pages it sells. This is a per-host setting, off by default, that a sys-admin switches on (#142, Phase 2). The platform stays the seller of record on checkout, receipts, emails and payment pages, and keeps a small "Booked through" mark. Occasion themes still apply on top, within the rules in the design system's Surfaces section.
- **Why:** Josh (30 November): "the platform but make this a configuration which we can turn on for revenue by making tenants pay a little extra to show their brand." One brand builds trust and recognition across hosts, which matters for an unknown name selling to guests and agents. White-label branding is a familiar paid extra for marketplaces and storefront platforms, and 82Brands is the seller of record anyway (D24). The price of the add-on is a business decision, made when it is built.
- **Replaces:** The open question "brand architecture" in the design system and PRD. Until #142, any host overrides in `themeSkin` are platform-set occasion themes only.

## 2026-11-30 — D39: How the quote engine counts units, checks dates and takes deposits
- **Decision:** The planner (#111) prices an occasion's day with one engine, `quoteDay()` (`layers/catalogue/shared/utils/quote.ts`), served by the public `POST /api/plan/quote`. The request says only which occasion, the date, the number of guests and (for stays) nights. Every amount, seat count, schedule and deposit comes from the database.
  - **Per person:** one unit per guest, at least the product's minimum.
  - **Group:** one price per group of up to `maxGuests` (one group when there is no maximum).
  - **Car:** one per car of `maxGuests` seats.
  - **Night:** rooms of `maxGuests` guests × nights.
  - **No guessing:** a car or night with no seat or room size, and any stop without a guest price, shows "to confirm" rather than a guessed figure. A stop whose product isn't published shows no units or price.
  - **Totals:** a total, a per-person share and a deposit (the policy preset's percentage, rounded up to the pesewa) only when every stop is priced.
  - **Dates:** a stop is open on a day its schedule rules cover, unless an exception closes it. It is full when the guests or units exceed the slot's capacity (the exception's capacity that day if set). With no schedule it is "on request", so the partner confirms the date.
  - **Limits:** dates from today to 18 months ahead, 1 to 200 guests, nights 1 to 30. Nothing is held or booked by a quote.
- **Why:** The planner needs real totals as the guest talks. Partners haven't given seat counts, room sizes or schedules yet (the seeds have none), so the engine must be honest about what it doesn't know rather than invent capacity. Booked counts against capacity come with bookings in slice 3.
- **Replaces:** The open "pricing and policy engine" and "schedule rules to slots" items in slice 2 of `docs/build-plan.md`, for quoting. Holds and booked capacity follow in slice 3.

## 2026-11-30 — D40: The experience before the experience; the planner is keep-or-skip, the day against the sky, and shape it
- **Decision:** Product principle: *we deliver the experience before the experience.* Planning on the site must itself be an experience, unmatched anywhere (PRD, "The experience before the experience"). The planner (#111) is built as three screens that work as one:
  - **Keep or skip:** a deck to build your own, made for groups, with a plain list one tap away.
  - **The day against the sky:** the plan as a timeline from dawn to dusk under a boarding pass, also the starting point for an occasion's ready-made plan.
  - **Shape it:** drag to move with snapping and clash warnings, tap to swap or remove, tap a gap to add, or say it.

  Build order: the sky plan on the quote engine (D39) first, then shaping, then keep or skip (solo first, shared decks with group trips, D31), with the list throughout.
- **Why:** Josh (30 November) chose these over the first planner drafts, which lacked innovation: "we are selling experience so we should give them an experience even in the app that is unmatched anywhere."
- **Replaces:** The "one question at a time as a conversation with a live itinerary card" wording in #111 and the first planner drafts (C-Planner, C-Build). C-Build stays as the list view. The talk bar and voice stay in every screen.

## 2026-11-30 — D41: A shaped day is quoted from the guest's own list of stops
- **Decision:** `POST /api/plan/quote` takes an optional `stops`, the guest's own day as product slugs in order (1 to 12, each once). Each must be one of the occasion's own stops (which may still be drafts, shown as "to confirm") or a published product; anything else is refused with 400. Labels, prices, units, schedules and the deposit still come only from the database, and the occasion's policy still sets the deposit. The times a guest picks (drag, nudge, "move lunch to 3pm") stay in the browser with the plan; the engine prices the stops, not the clock.
  - **Clash rules** in the timeline (`layoutDay`): a stop can't start before the one before it ends or before you arrive; lunch from 12:00 and usually until 16:00, dinner from 18:30; a stop with a schedule starts only at its start times. These are the guide's suggestions until partners give opening hours.
  - **Swap and add options** are published products from `GET /api/experiences`, which now also carries each product's kind, group limits and how it books.
- **Why:** Shaping the day (D40) means guests swap, remove and add stops, and the meter must stay on real totals as they do. Taking slugs, never amounts, keeps D39's rule that every figure comes from the server.
- **Replaces:** D39's "the request says only which occasion, the date, the number of guests and nights": the request may now also say which stops.

## 2026-12-02 — D42: Stock photos for testing, real photos before go-live
- **Decision:** Products get photos by link (`product.photos`, alt text required, the first is the cover). Until real photos are taken, `seeds/stock-photos.json` gives Senchi Retreat's products free Unsplash stock photos, credited "(stock photo)" on the product page, filling only products whose photos were never set (removing them in the back office keeps them removed) and stopping after 8 February 2027. The database is truncated before go-live, the stock file is deleted, and real photos are uploaded (#50). WhatsApp help uses Josh's number as a placeholder until the business line exists (#189).
- **Why:** Josh (2 December): "lets use stock to get things ready and fully tested, we will truncate db and use real once we are ready." Testing the guest pages without photos hides layout problems that photos bring.
- **Replaces:** Nothing; uploads through the files layer (`photo_file_ids`, Supabase Storage in the TRD) still come with #50.

## 2026-12-02 — D43: Approximate foreign prices from a free daily rate
- **Decision:** Guests whose browser is set to the UK, the US or Canada, or the euro area see "about £18" (or $, €) beside cedi prices. The rate comes from the Exchange Rate API's open access endpoint (no key, updated daily, attribution "Rates By Exchange Rate API" in the guest footer), cached on the server for six hours. Amounts are rounded so they never look exact; cedis are always the price charged. If the source is down, pages show cedis only.
- **Why:** The personas review (2 December) found the diaspora planner thinks in pounds or dollars and leaves to convert. A free, keyless daily source costs nothing and needs no account; a paid feed or Paystack's own rates can replace it if the source becomes unreliable.
- **Replaces:** Nothing.

## 2026-12-02 — D44: Two doors, Experiences and Stays
- **Decision:** Guests start from Experiences or Stays: two links in the middle of the header on screens 768 px and wider, and under the header on the home page on phones (Josh, 2 December, after the canvas designs). The Stays door asks when, nights and who, lists published stays priced by the quote engine, and offers what's open on the first day; **Make it a trip** plans it as a new bookable occasion, **A stay by the Volta** (`stay-by-the-volta`: a night with breakfast and an optional Accra transfer, 1 to 10 guests, the Standard policy), which also shows among the Escaping occasions. On the Experiences side, Make it a night? and the planner's Stay the night offer a published stay when a day ends late.
- **Why:** Josh's idea (1 to 2 December): two clear ways in rather than tabs plus a second search. The planner needs an occasion for its policy and group size, so a stay-led trip gets one of its own.
- **Replaces:** D2's line-up of seven bookable occasions: there are now eight. Kept experiences sit on the first day for now; planning each day of a longer stay is #201.

## 2026-12-03 — D45: Trips plan day by day
- **Decision:** On a trip with nights every stop has a day: 0 is the arrival day and the last is the day you leave. The quote engine checks each stop on its own day's date and a stay on every night (rooms counted per night), the planner shows each day (days in between start at 09:00 after breakfast, the day you leave after check-out at 11:00), and the Stays door offers what's open on each day.
- **Why:** Josh (2 December): a full end-to-end trip needs it, and booking (slice 3) will hold each stop on its own date, so the quote must know each stop's date before holds are built. Moved from later into slice 2 (#201).
- **Replaces:** D44's "kept experiences sit on the first day for now".

## 2026-12-03 — D46: Stays carry who they suit, and the planner picks the one that fits
- **Decision:** Each stay carries a fit (`product.stay_fit`): the occasions it suits, its feel (quiet, lively, romantic, family, group, solo, work), a price band (light, middle, treat) and a `together` key shared by units at one place. `suggestStays()` ranks stays for the occasion, the group, the nights and what the guest tapped or said (Spend: Light, Middle, A treat; Feel: Quiet, Lively), and when no one place sleeps everyone it puts units at one place together (F1 + F2 for a team of 10), sharing out the beds. `GET /api/stays/suggest` serves it; every amount still comes from the quote engine, which now prices a stay for its share of the group (`{ product, guests }`). The shares must add up to the group, or the quote refuses.
  - **In the planner** the occasion's own stay is my pick until the guest picks one: I swap it for the best fit and say why, and it follows the group, dates, spend and feel. A stay the guest picks stays theirs unless it can no longer sleep everyone. On a day trip, **Make it a night?** (or **Or stay the night?** when the day ends late) offers the best fit.
  - **Senchi's own units are test listings** until 8 February 2027 (`seeds/test-stays.json`, `hostUnits`): F1, F2, F3, and F4 as Layout 3 of the split study (a two-bedroom garden flat and a studio), supplied by Senchi Retreat itself, open every night, at the brief's weekday rate for F2 and F3 (GH₵600 net a night, platform price GH₵704; weekend rates are #209) and estimates for F1 (GH₵1,600), the garden flat (GH₵1,000) and the studio (GH₵350). They go with the test data before go-live; real listings come when an opening date is firm (#65).
- **Why:** Josh (3 December): stays should be suggested from the theme being planned, so one person on a quiet, budget day trip sees the studio, and a team of 10 sees Senchi's flats put together when they're free, with the choice always theirs. Matching on who a stay suits, rather than tagging stays with themes one to one, lets one flat serve several occasions and lets size and spend decide too.
- **Replaces:** D44's "the planner's Stay the night offers a published stay when a day ends late" (it now offers the best fit on any day trip), and the planner's first-published-stay pick. F4's layout and F1's use are still open decisions (Senchi HQ); the seed changes if they go another way.

## 2026-12-03 — D47: Minimum nights by arrival day; a studio sleeps two but suits one
- **Decision:** A stay has a minimum number of nights (`product.min_nights`, 1 by default), and each schedule rule may ask for more for arrivals on its days (`schedule_rule.min_nights`), so a partner can set "arrive Friday or Saturday: at least 2 nights; any other day: 1". The quote engine marks a shorter stay `too_short` with the nights it needs, which blocks booking; the Stays door and the planner say why and offer **Make it N nights**; suggestions leave such stays out for shorter trips; a stay the guest picked is kept, locked, rather than swapped. A stay's fit gains `comfortableFor`: how many it suits when fewer than it sleeps. The studio sleeps 2 and suits 1, so a couple can book it: it's labelled "best for one, tight for two", ranks 2 points lower, and the planner names the roomier option and what it costs more. The test seed adds Weekend Cabins (2 nights from Friday and Saturday) and makes the studio "Compact studio", sleeping 2.
- **Why:** Josh (3 December): "a studio can take a couple ... don't prevent a couple from booking a studio", and "some partners have ... minimum stays ... a rolling scale ... especially weekends ... else partners will not want to use us." Minimums by arrival day are how lodges and Airbnb set them, and the "one rule per weekday" check (#178) already gives each day one answer.
- **Replaces:** D46's studio for one (`maxGuests` 1). Stays had no minimum before.

## 2026-12-03 — D48: The stay suggestions' points are a setting, tuned in System → Suggestions
- **Decision:** The points the suggestion engine gives (made for the occasion, the occasion's own stay, feel, spend, empty beds, units put together, tight, the host's own stay, on request, and the price bands for stays with none set) live in a platform setting, `stay_suggest.weights` in the new `platform_setting` table, over defaults kept in code. Sys-admins change them in **System → Suggestions**, which ranks a trip they describe with the points as typed, saved or not, and shows each stay's points broken down. Saving is validated (whole points 0 to 20; bands in pesewas) and audited with each change; guests get the new ranking within a minute.
- **Why:** Josh (3 December): "I hope we have an actual configurable auto suggesting engine ... and we won't be able to tweak suggestion logic easily later." What a stay suits was already data; the weights were constants in code.
- **Replaces:** The fixed points in D46 and D47, which are now the defaults.

## 2026-12-03 — D49: Every stay has its own page; book it alone or with things to do
- **Decision:** A stay card on the Stays door opens the stay's own page, `/stays/<slug>` (the product page, wider, with the booking box beside it on laptops and under it on phones). The booking box carries the door's dates, nights and group in the address, prices them from the quote engine (`GET /api/stays`), and offers **Book this stay** (the planner on A stay by the Volta with the stay only, no transfer or extras) or, once the guest keeps things to do, **Book with N things to do**. The keep chips move from the door's cards to this page. Every product page opens with a photo grid (one large and up to four small on screens 768 px and wider; a swipe strip with "1 / 5" on phones) and a full-screen viewer; the planner's stop sheet shows all the stop's photos the same way. The door shows stays four to a row from 1024 px (three from 768, two from 480), as square photo cards with the price on the photo. `/stays/<slug>` answers for stays only; search engines get `/experiences/<slug>` as the one address.
- **Why:** Josh (3 December): "there is no way to view the listing ... what if i just want to ... book a stay", "airbnb shows their listing page with a lot of images arranged in a nice grid", "from planner if i click a stay i only get 1 image", and "we should show 4 cards on each row".
- **Replaces:** D44's **Make it a trip** on each Stays door card, which went straight to the planner; the door's cards no longer offer things to do.

## 2026-12-03 — D50: The guest site installs as an app; updates wait for a tap
- **Decision:** The guest site is a progressive web app (`@vite-pwa/nuxt` 2, Workbox). Guests install it from **Get the app** in the footer (the browser's prompt on Android and laptops; the Share → Add to Home Screen steps on iPhone). Pages and the public catalogue are network first with a copy kept for offline; hashed build files and photos are kept once used; prices, plans, anything signed in, the back office and draft previews are never cached. A new release shows "A new version is ready" with **Refresh** and **Later**, on every page, found by Nuxt's hourly build check and again when the app returns to the front after 15 minutes; nothing reloads by itself, and plans are saved on the phone so Refresh loses nothing. `NUXT_PWA_SELF_DESTROY=true` at build is the kill switch: `/sw.js` becomes a worker that deletes its caches and removes itself from every phone.
- **Why:** Josh (3 December): "if people install it how do we update it? do they get a message to update or how does that part work? also the apple install steps". Network first keeps every opened app on the latest release with a signal, which matters more than offline speed while prices and availability change daily; the prompt avoids reloading a guest mid-plan.
- **Replaces:** Nothing; #33 and the install part of #96. The TRD's "catalogue cached and refreshed daily" (T9) becomes network first with a day-old copy for offline, so back-office changes show on the next load.

## 2026-12-03 — D51: Saved lists: named lists, a heart, and anonymous save counts
- **Decision:** Guests save stays, things to do and occasions with a heart on every card and on each product page. Lists are named from the start: the first heart makes **My saves**, later hearts go to the list used last, and **Change list** (in the toast after a save) ticks the item into any list or starts a new one by name. An item can sit in several lists; a filled heart takes it off all of them, with Undo. Up to 20 lists of 100 items, kept on the phone (localStorage: slugs and dates only) until guests can sign in. `/saved` shows each list with **Plan a stay with these** (or **Plan a day with these** when there's no stay), **Share on WhatsApp** (a link with the list's name and slugs that anyone can keep as their own list), Rename and Delete. Each heart on a product also adds one to an anonymous daily count (`POST /api/saves` → `product_save_day`: product, day, saves, unsaves; nothing about the guest), shown to hosts as **Saves (30 days)** in the catalogue.
- **Why:** Josh (3 December), choosing among the PRD's options: "named lists, heart and count saves".
- **Replaces:** The PRD's proposed single list for Phase 0 and counting only after launch. The planner now also takes `?with=` alone (a day out with those things), beside D49's `?stay=&with=`.

## 2026-12-03 — D52: Accessibility and SEO gates are hard now; performance has a floor of 65 until #239
- **Decision:** The smoke test runs axe (WCAG 2.1 A and AA, phone and laptop widths) and Lighthouse CI (mobile profile) on every guest page: home, both doors, the planner, Saved, privacy, all 11 occasions and a published stay and experience. Hard fails: any axe problem, Lighthouse accessibility under 95, SEO under 100 on pages meant for search (the planner and Saved are `noindex`), performance under 65, layout shift over 0.1. Performance under 90 and JavaScript over 200 KB are warnings until #239 brings every page to 90, when the floor becomes 90. Pages and build files are now sent compressed (brotli, else gzip) and small chunks are merged.
- **Why:** #115 asked for performance 90 or more as a hard gate, but the production build scores 69–90 today (accessibility is 100 and SEO 100 now). Failing every pull request until the JavaScript and CSS work in #239 is done would stop all other work; a floor catches a real regression (a page dropping 20 points) without blocking. Compression alone took the home page from 56 to about 85.
- **Replaces:** #115's "a pull request that drops below the bar (performance 90) fails", until #239 is done.

## 2026-12-03 — D53: Performance 90 is a hard bar now; the site is English only in Phase 0
- **Decision:** The Lighthouse gate fails a pull request when any guest page's performance, on the median of three runs (phone profile), is under 90, as #115 first asked; accessibility 95 and SEO 100 likewise use the median. The bars are written into CLAUDE.md as a critical rule and are never lowered to get a pull request through. To get there (#239): guest pages no longer download the Better-Auth client (the auth plugin and middleware import it only for signed-in pages), the i18n messages are precompiled from `i18n/locales` so the message compiler is gone, guest pages go out without module-preload hints, Nuxt UI only styles the components the app uses, occasion pages use plain markup instead of Nuxt UI's button and badge, the interest form, app-update card, install sheet and save sheet load when needed, the Stays door draws its first row of cards first and each card's other photos when the guest reaches for them, and Saved's heading and intro are server-rendered. **The site is English only in Phase 0**: French and Spanish (the starter's back-office translations) are removed, which also removes the `/fr` and `/es` addresses and the back office's language menu.
- **Why:** Josh (3 December): "90 as hard bar. So fix all speed issues and put hard rule in project notes". Each extra language tripled the routes the browser builds at start-up and nothing for guests was translated; Ghanaian languages and French come with #130 as locale files.
- **Replaces:** D52's floor of 65 with a warning under 90; the three locales and `prefix_except_default` in `nuxt.config.ts`.

## 2026-12-03 — D54: Guest body text uses the phone's own font; headings keep the occasion's
- **Decision:** On guest pages (`data-mode="guest"`) body text is set in the system font stack (San Francisco on iPhone, Roboto on Android, Segoe UI on Windows); headings keep each occasion's heading font (and Plus Jakarta Sans on the home page and doors). The occasions' `bodyFont` stays in the seed but isn't used on guest pages; Source Sans 3 is no longer loaded, and Inter and Source Serif 4 load only their heading weights. The back office keeps Plus Jakarta Sans throughout. Fonts come from @fontsource npm packages, upright Latin faces only.
- **Why:** Josh (3 December), choosing between phone font for body, keeping every theme font, or loading fonts after the page: "Phone font for body". Each occasion page downloaded two or three font files (up to about 160 KB) before its first paint; without the body font, occasion pages went from 83–89 to 90–93 on Lighthouse's phone profile.
- **Replaces:** D36's body font per occasion on guest pages (`--theme-font-body`).

## 2026-12-03 — D55: The public API v1 is read-only, keyless and built from named fields
- **Decision:** `/api/v1` serves occasions, published experiences and stays, partners and day-by-day availability as JSON, described by an OpenAPI 3.1 document at `/api/v1/openapi.json` and linked from `/llms.txt`. No key or sign-in; CORS open to any site without credentials; GET only; 120 requests a minute per address (429 with `Retry-After`). Every response is built by copying named fields (`layers/catalogue/shared/utils/apiV1.ts`), so a new column never reaches it by accident. Prices are guest prices from the pricing engine and the quote engine (D35, D39); availability takes only product, date, days (up to 14), guests and nights. Addresses point at the one canonical page (`/experiences/<slug>`, D49). Within v1 changes are additive; anything else is `/api/v2`.
- **Why:** #118 and D34: agents and partners need the catalogue as data, and an open, documented API gets Senchi recommended by assistants that can call it. Reading the same published records as the pages and llms.txt keeps one rule for what's public.
- **Replaces:** Nothing. Agent quotes for a whole plan, holds and payment links (D34) wait for checkout in slice 3.

## 2026-12-03 — D56: Guest pages are built without Nuxt UI; the back office keeps it
- **Decision:** Guest pages (layout `guest`) render without Nuxt UI's `<UApp>` and without its stylesheet. `app/assets/css/main.css` is the guest sheet (Tailwind for the guest layers, the design system, theme skins); `app/assets/css/backoffice.css` adds Nuxt UI and every layer and loads with `BackofficeShell` (which wraps `<UApp>`) on every other page. Guest toasts use `useGuestToast()`. Moving between the guest site and the back office is a full page load. Guest files use plain markup, design-system utilities or `var(--ui-primary)`, never Nuxt UI components, `useToast()` or Nuxt UI colour utilities; a unit test and the smoke test check it.
- **Why:** #243: three guest pages sat at 88–91 in CI, so the hard bar of 90 (D53) passed or failed by chance. This took the first script from 138 KB to 108 KB compressed and the stylesheet from 23 KB to 10 KB compressed; pages now measure 93–97 locally.
- **Replaces:** One stylesheet and `<UApp>` on every page (since the starter). Nuxt UI stays the back office's component library (D36 unchanged).

## 2026-12-04 — D57: Booked inside the balance window, the guest pays in full
- **Decision:** A quote's deposit is the occasion's policy percent of the total (rounded up to the pesewa) and the balance is due the policy's days before the date. If that due date is today or already past when the guest books (for example, a Standard-policy trip booked 5 days before), the whole total is paid at booking and there is no balance. A policy with a 100% deposit or no balance days is always paid in full. The quote engine returns `depositPesewas`, `balancePesewas`, `balanceDueDate` and the `policy` (#32).
- **Why:** The presets say "balance 7 days before" but not what happens when there are fewer than 7 days left. Asking for a deposit with a balance already due would leave a payment to chase in the last days before a trip, when partners need confirmed numbers. Paying in full then is the usual practice.
- **Replaces:** Nothing; fills a gap in the PRD's policy table.
- **Status:** Confirmed by Josh, 4 December 2026. How it works and how to change a policy: `docs/manual/11-payment-terms.md`.


## 2026-12-04 — D58: Back-office text loads only in the back office; guest pages carry no translation code
- **Decision:** The `@nuxtjs/i18n` module is removed. vue-i18n stays, but only the back office loads it: `BackofficeShell` installs it in its setup (`app/backoffice/i18n.ts`), on the server and in the browser, before any back-office page renders. Guest pages never render `BackofficeShell`, so vue-i18n and its messages are not in their JavaScript. The site's language is `useSiteLocale()` (`app/composables/siteLocale.ts`, English only, `SITE_LOCALES`). `app.vue` reads it for `<html lang>`, and the back office's vue-i18n follows it. `useLocalePath()` stays as a function that returns the path unchanged, because addresses have no language prefix (D53). Messages are still compiled at build time by `@intlify/unplugin-vue-i18n`, set up in `nuxt.config.ts`.
- **Why:** #259. Pull requests #242 and #247 failed the 90 bar on one page each at 0.89, on slower GitHub runners. The i18n stack (`@nuxtjs/i18n`, vue-i18n, intlify) was in every guest page's first script, about 57 KB raw and 21 KB compressed, though guest pages show plain English and never translate anything. Without it, the first script went from 125 KB to 105 KB compressed. On the same machine, alternating runs against `develop`, the median score rose 1 to 4 points (the Stays door from 92 to 96) and the largest paint came 100 to 170 ms sooner.
- **Replaces:** The `@nuxtjs/i18n` module and `app/i18n/i18n.config.ts`. D53's "English only in Phase 0" stands.
- **When guest languages arrive (#130):** guest pages will need translated text again. Load a language's messages only on the pages and for the visitors that need them, and measure against the D52 bars before merging. `docs/code/32-i18n.md` lists the steps. Approved by Josh, 4 December 2026.

## 2026-12-05 — D59: No cookie notice while the site sets only essential cookies
- **Decision:** The starter's back-office toast ("We use first-party cookies…", Accept / Opt out) is removed. The site sets only the cookies it needs to work, all of them for signed-in staff. These are Better-Auth's sign-in cookies (`better-auth.session_token`, `better-auth.dont_remember`) and the back-office sidebar's width (`dashboard-sidebar-default`, a setting the user changes themselves). Checked in a browser on 5 December 2026. Guest pages set none; a guest's plan and saves stay in the browser's own storage on the phone (IndexedDB and local storage). Cookies the site needs to work don't need consent, so there is nothing to ask.
- **Why:** #86. The toast covered the bottom right of every back-office page, including System → Audit log paging. Its Opt out button did nothing, and it asked about cookies the site doesn't set.
- **Replaces:** The starter's cookie-consent toast in `layers/shell/app/layouts/admin.vue`.
- **When this changes:** before the site adds any analytics, advertising or other non-essential cookie or tracker, add a consent bar that blocks it until the visitor agrees. The bar must be small, must not cover content, and must have a working "No". Record it as a new decision. The privacy page is #63.

## 2026-12-06 — D60: The Files page is for sys-admins until a host needs files
- **Decision:** `/admin/<organisation>/files` is served only to sys-admins, refused (Page not found) to everyone else by the server and in in-app navigation, and stays out of the menu. It keeps its platform-wide list of uploads through the sys-admin list route. A tenant-scoped files API is built when partner documents or uploaded photos need storage (#267).
- **Why:** #73. The page read `/api/admin/list/file`, which is sys-admin only since D27, so owners got an error page. No Phase 0 screen needs tenant files: product photos are links (#193) and partner agreements are signed outside the app. Building an organisation-scoped file store now would mean a migration, a storage choice and new routes for no current user.
- **Replaces:** The starter's Files page, open to any signed-in member.

## 2026-12-06 — D61: Two-step sign-in with an authenticator app; money routes require it
- **Decision:** Anyone with a password can turn on two-step sign-in in Settings → Security: after the password they type a 6-digit code from an authenticator app (TOTP, Better-Auth's `twoFactor` plugin), or one of ten single-use backup codes. A device can be trusted for 30 days. Sys-admins must have it on before any route that moves money will run: checkout, refunds, partner payouts and their OTPs (`requireMoneyAdmin()`, read from the database). Reading payments still works without it, and System → Payments says what to do. Owners are asked to turn it on before real bookings but aren't forced yet. The secret and backup codes are stored encrypted in `two_factor`, which has RLS on, no policy and no API. One-time values (the half-finished sign-in, trusted devices, reset tokens) are kept in Postgres (`verification.storeInDatabase`), like sessions (D22).
- **Why:** #48: protects client money before real payments (T5, D27). An authenticator app works offline and costs nothing, unlike SMS codes, and Ghana's SIM-swap fraud makes SMS the weaker choice. Forcing it only where money moves keeps CI and day-to-day back-office work unchanged, and Josh can turn it on before Paystack goes live. Keeping one-time values in Postgres fixes #269: our cache can't use a value up atomically, so codes and reset links failed.
- **Replaces:** The open item "Second factor for admins" in the security baseline's known gaps. Payment routes previously needed only the sys-admin role (D17, D23).
- **Not covered:** Google sign-in (off unless configured) skips the code; requiring it for owners is a switch to add before hosts other than Senchi join.

## 2026-12-06 — D62: Confirmations name the seller; a product's own cancellation terms replace the 14 and 7 days
- **Decision:** Every booking confirmation, receipt and booking page names the seller from configuration (82Brands, D6) as the party that took the booking. Where a partner's Schedule A row gives a product its own cancellation terms ("own cancellation terms, if shorter", stored as `product.partner_cancellation`), the product's page, the planner and checkout show those terms instead of the 14 and 7 days, the booking copies them, and refunds follow them. D9 still holds: no guest terms more generous than what the partner's terms let us recover. Built in #273 (slice 3).
- **Why:** The one-page partner agreement names 82Brands as the seller for site bookings and has a per-experience field for shorter terms (Build and Operations, via the Senchi Department Inbox, 28 November).
- **Replaces:** Nothing; adds to D6 and D9.

## 2026-12-06 — D63: F4 is one key; F5 is a parent with two child keys
- **Decision:** Room inventory follows the F4 and F5 plan (Senchi F4 and F5 unit descriptions, booking-engine section, https://claude.ai/artifact/Xs41E63J5z7WCL6mnrhd6T). **F4** (unit B, 280 sq ft) is an ordinary room: one key, no rules. **F5** sells whole as a two-bedroom suite (A1 and A2, 500 sq ft) or as two child keys, **F5a** (224 sq ft) and **F5b** (276 sq ft). Three rules: selling F5 blocks F5a and F5b for those nights; selling F5a or F5b blocks F5; F5a and F5b don't block each other. Capacities: F4 sleeps 2; F5a sleeps 2; F5b sleeps 2, or 4 with the sofa bed; F5 whole sleeps 4, or 6 with the sofa bed, and 6 is sold as a catered stay (two washrooms, one kitchenette). Each key has a kitchenette (two-burner hob, hood, sink, microwave, under-counter fridge; no oven). Built when Senchi rooms are sold (Phase 2, #274); the test seed's `senchi-f4-family` and `senchi-f4-studio` are replaced then.
- **Why:** Josh chose the three-key plan for the F4 block (Design, via the Senchi Department Inbox, 4 December). Keeping every blocking rule inside F5 keeps F2, F3 and F4 simple.
- **Replaces:** The seed's two F4 test units (a family room and a studio), which assumed one suite.

## 2026-12-06 — D64: Paid remote testers work in a Test Lab inside the back office
- **Decision:** A small paid team of remote testers (3 to 6; 4 to start) runs the Senchi test plans through a **Test Lab** in the back office (`/lab` for testers, System → Test Lab for sys-admins), built in #279 to #282. Test plans stay Claude Docs ("Senchi test plan: <area>"); their tests are loaded into Test Lab by section and number.
  - **Testers:** invited by a sys-admin; own login with two-step sign-in (D61); no organisation role and no sys-admin role. They use the guest site, test accounts in a test host organisation where a section needs the back office, and Paystack test cards only. Sections that need sys-admin stay with Josh. A contractor agreement with confidentiality comes before access.
  - **Rounds:** before launch, a full round per release; after launch, a regression round per release plus spot checks on real devices, on a staging environment once production has live keys (#284). Every pull request lists its plan's new and changed sections (PR template, CLAUDE.md rule 12), so a round can be assigned from it.
  - **Report, one per test:** tester, test number, date, device and model, operating system and browser (filled in from the phone, confirmed by the tester), network (Wi-Fi, 4G, 3G or patchy) with a speed-test figure, town (never GPS), build (version and commit from `/api/health`, #278), result (pass, fail or blocked), notes and steps, minutes spent, up to 5 screenshots or a recording link.
  - **Device and network matrix,** each section's target every round: iPhone, Safari, 4G; Samsung, Chrome, Wi-Fi; Tecno or Infinix, Chrome, 3G or patchy; any Android, Opera, 4G; laptop, Chrome or Edge, Wi-Fi (back-office sections only). From Ghana's phone market (StatCounter, August 2026: Apple 33%, Samsung 25%, Tecno 12%, Infinix 6% of phones; Chrome 57%, Safari 27%, Opera 11% of mobile browsers). The coverage grid shows sections against these cells.
  - **Review:** a sys-admin (the Site chat or Josh) accepts or rejects each report with a reason. An accepted failure becomes a GitHub issue labelled `bug` and `tester-report`, with the test number and a link to the evidence, and the report keeps the issue number; a duplicate is linked to the open issue instead.
  - **Pay (configuration, estimates from Finance, 6 Dec, until Josh agrees them):** GH₵35 per verified hour. Verified time is the minutes logged on accepted reports, capped at 1.5 times the test's standard time; rejected reports earn nothing. Quality bonus GH₵10 per accepted failure that opens a new issue, up to 10% of that tester's monthly base. 8 hours per tester per month; all testers together capped at GH₵2,500 a month. A payout list on the 1st; Josh pays by mobile money from 82Brands profit, never the Senchi build money. Withholding tax follows the accountant's answer (#59).
  - **Data:** testers never see real guest data. MoMo numbers are visible only to the tester and sys-admins and never logged; screenshots are private to the tester and sys-admins; GitHub issues link to the report, never carry the screenshots.
- **Why:** Josh's ask (Senchi Department Inbox, 6 December). His working idea was a separate Claude app, "Senchi Test Lab". People outside the organisation can only read a Claude app's data unless they are made Editors, and Editors could also republish the page, read everyone's pay and accept their own reports. The back office already has invitations, two-step sign-in, private file storage and server routes, and needs one GitHub token (#283) to open issues. Testers report from the same phone they test on.
- **Replaces:** The idea of a separate Senchi Test Lab Claude app. Nothing in earlier decisions.

## 2026-12-06 — D65: Testers' screenshots are kept small and private in Postgres, for 60 days after review
- **Decision:** A tester's screenshots (up to 5 per report) are shrunk on the phone to at most 1,280 pixels and 700 KB, sent as JPEG, PNG or WebP, and stored in `test_evidence` in Postgres. Only the tester who sent one and sys-admins can open it (`GET /api/lab/evidence/:id`; 404 for anyone else). They are deleted 60 days after their report is reviewed, and after 2 days if never attached to a report. Recordings stay as https links. Built in #280.
- **Why:** The live site stores uploads on Railway's own disk (`NUXT_APP_STORAGE=local`), which is wiped on every deploy, and its file stores are public. Postgres is private, backed up and already there. At about 150 KB a screenshot, screenshots mostly on failed tests, and a 60-day limit, the table stays in the tens of megabytes.
- **Replaces:** D64's and the TRD's "private storage under `test-lab/<report>/`". If a private bucket is set up later, evidence can move there without changing the screens.

## 2026-12-06 — D66: Trips go to WhatsApp Events through the organiser, not the business
- **Decision:** The site doesn't try to create WhatsApp events. After booking, **Plan it with your group** shares the trip to WhatsApp, and the organiser turns it into an event there. It shares a read-only **trip card** (`/t/<token>`: date, stops with times, meeting time and place, directions, calendar; no names, contact details or amounts) with the occasion's cover photo and Growth's wording for that theme, through the phone's share sheet with the cover as a file where the browser allows, otherwise `wa.me/?text=`. Built in #287 (slice 3).
- **Why:** Competition move 1 (Go-to-Market Strategy; Growth, via the Senchi Department Inbox, 6 December). WhatsApp's Events update of 5 November 2026 is in the app only; the Cloud API, checked 6 December 2026, sends text, media, interactive and template messages and manages groups, but has no event type or events API. Groups already plan in WhatsApp, so the site meets them there and keeps what WhatsApp can't do: the priced, booked plan and one payment.
- **Replaces:** Nothing; extends the planner's Share this plan. Recheck at Growth's monthly competition scan; if Meta opens events to businesses, record a new decision.

## 2026-12-06 — D67: An own day is priced under its mood's first bookable occasion
- **Decision:** "Build your own" (#111) opens an empty day at `/plan/<occasion>?own=<mood>`, where the occasion is the first bookable one in the mood in the home page's order (celebrating: Anniversary or birthday; escaping: Lake day-out; work: Team day-out; events: Funeral weekend; no mood: the first bookable occasion). That occasion's group size and policy (the deposit and balance date, D57) apply to the own day; its stops don't. Own days are saved on the phone apart from the occasion's own plan.
- **Why:** The quote engine prices a day under an occasion (D39) and takes the deposit from its policy. An occasion per mood gives own days the right look and terms with no change to the engine, the API or the seeds. A theme-less quote would need a platform default policy, which the accountant's answers (#59) may still change.
- **Replaces:** Nothing. If own days later need their own terms, add a hidden "own day" occasion per mood and point `ownAnchor()` at it.

## 2026-12-06 — D68: Checks use fewer GitHub minutes: the smoke test runs on ready pull requests only
- **Decision:** A newer push cancels a check run it replaces (CI, smoke test, docs guard, migration guard). The smoke test runs on pull requests that are ready for review, not drafts, and that change more than `docs/` and Markdown files, and on pushes to `master` (releases); it no longer runs again when a pull request merges into `develop`. CI skips docs-only pull requests but still runs on every push to `develop`. Chats open pull requests as drafts while they are still pushing and mark them ready when done (CLAUDE.md rule 5). Josh merges only pull requests whose smoke test has passed. The migration workflow and Railway's Wait for CI (D29) are unchanged.
- **Why:** The private repository's 2,000 free Actions minutes a month ran out on 6 December, so checks stopped starting. Since 1 December the smoke test had used about 1,480 of about 1,810 minutes: 154 runs, about 10 minutes each, a full run on every push to a pull request and again on each merge. Josh doesn't want to pay or change the setup; with this, each pull request needs about one smoke run.
- **Replaces:** The smoke test on every push to a pull request and on pushes to `develop` (D21, D29).
## 2026-12-06 — D69: Booking submit holds places for 15 minutes, keyed by the phone's own id; guests reach a booking by a signed link
- **Decision:** `POST /api/bookings` (#35) prices the trip again with the same code as the quote (`planDay()`, D39, D41) and, in one transaction, creates the booking and its lines and holds places. Holds lock the slots in id order (`SELECT … FOR UPDATE`); free space is capacity − booked − active holds that haven't expired, so a hold stops counting the moment it runs out and the minute-by-minute sweep only tidies up and moves unpaid bookings to `expired`. A stay holds a room on each night; a stop with no schedule holds nothing and its line is `requested` (the partner confirms). A day with a stop still to price, or an occasion that books by quote, starts as `requested` with nothing held. All stops must come from one host. The phone's UUID (`idempotencyKey`) is unique: a retry returns the same booking, and the same key with a different trip is refused (409). The guest's page and status read through `GET /api/bookings/:code?token=…`; the token is signed with a key derived from the auth secret and lasts until 60 days after the trip (TRD T4), and a wrong code or token both answer 404. Until `NUXT_PUBLIC_BOOKING_OPEN=true` only a signed-in sys-admin can submit, from System → Payments card 6, so staging can be tested before guests can book. Contact details live only on `booking`; the host's members can read them, the supplying partner sees its lines and never the booking. Booking codes are `SNCH-` and six letters or digits without 0, O, 1 or I.
- **Why:** TRD Availability and Idempotency, made exact for slice 3. Working free space out from unexpired holds inside the lock means a slow or failed sweep can never cause an oversell or keep places from guests. Allowing a sys-admin before booking opens keeps D32's switch for guests while the payment path is tested.
- **Replaces:** Nothing; the TRD's "Booking engine" stands. `slot.held` now counts holds still marked active, and the slot sync closes rather than deletes a slot any hold names.

## 2026-12-06 — D70: A booking takes several payments, each with its payer and reference; refunds are per payment
- **Decision:** Groundwork for split payment (#104, D31). Every booking has payers (`booking_payer`): number 1 is the organiser, made at submit, whose contact stays on the booking; Phase 1 adds payers 2, 3… with their own contact and share. Every Paystack charge attempt is a `payment` row naming its payer, its purpose (deposit, balance, full or share), its amount and its own reference: `<code>-<attempt>` for the organiser, as the TRD has it, and `<code>-P<n>-<attempt>` for other payers. Refunds are `payment_refund` rows against one payment, full or partial, `pending` until Paystack's refund.processed or refund.failed; one payment can never return more than it took, checked under a row lock. The booking's paid, refunded and kept amounts are sums over its payments. `nextCharge()` asks one payer for the deposit (or the whole total when there's no balance, D57), then the balance; a payer with a share for what's left of it. System → Payments refunds of a booking's payment go through the same per-payment check and are recorded on the booking; console test charges (`TEST-…`) still go straight to Paystack. Phase 0 still has one payer per booking.
- **Why:** So split payment (#98) needs no rebuild of the payment tables or the webhook (D31). Refunds checked per payment are what make several payers safe: a late or cancelled share is returned from the payment that paid it.
- **Replaces:** Nothing.

## 2026-12-06 — D71: Paystack notices are stored and processed by a job; late payments take their places back or are refunded in full
- **Decision:** The webhook (#37) checks the signature, stores the notice in `payment_event` (ids, references, amounts and statuses only; the event name and Paystack's data id are unique, so a repeat is stored once), answers 200 at once, and the `payments.event` job processes it with 8 retries and backoff; a five-minute sweep queues anything missed and marks notices that ran out of retries `failed` for System → Payments. A charge is applied only when Paystack's verify and our own payment row agree on amount and currency; otherwise the payment is `mismatch` and nothing else changes. Applying it turns the holds into booked places and moves the booking to `awaiting_partner`, `confirmed`, or on to `paid` when the whole total is in (both steps audited). A late payment (its holds ran out) takes its places again if they are still free; if not, its holds are let go, the booking is `expired`, and the payment is refunded in full at once. A second payment on a paid booking, or money for a cancelled one, is refunded in full too. `refund.processed` and `refund.failed` settle the refund rows, and an ended booking with nothing kept becomes `refunded`. Telling Josh on WhatsApp about a late-payment refund waits for messaging (slice 4); until then it is in the audit log. For the smoke test, `NUXT_PAYSTACK_API_BASE` can point at a stand-in Paystack on localhost, honoured only with a test key.
- **Why:** TRD Payments steps 3 and 4 and Late payments. Answering fast and processing in a job keeps Paystack's retries from piling up while Paystack's verify is slow, and lets a failed step retry without a new notice. Refunding automatically, not holding the money, is the TRD's rule for clashes; refunding duplicates the same way means no guest pays twice.
- **Replaces:** The inline processing and console logging in the webhook; the `processed_webhook` rows for Paystack (that table stays for other providers). System → Payments' event list now reads `payment_event` and shows how each notice was handled.

## 2026-12-06 — D72: Guest checkout starts from a booking and its signed link; a second tap reopens the same checkout
- **Decision:** `POST /api/bookings/:code/pay` (#36), with the booking's token, starts a Paystack checkout for what the booking needs next (`nextCharge()`, D70): the deposit, or the whole total when there's no balance (D57), then the balance. The request never sets an amount. Under a lock on the booking: a booking awaiting payment must still be inside its hold (409 once it has run out); a confirmed one pays its balance; anything else has nothing to pay. Each attempt is a payment row with its own reference, made inside the same lock as Paystack's initialise, so two taps at once can't open two checkouts, and a tap within 30 minutes reopens the open checkout for the same amount. Paystack's receipt goes to the guest's email or, for a guest who gave only a phone, the site's contact address tagged with the booking code (`hello+snch-7kq2md@…`). The return address is a path on this site (an outside address is ignored); by default the booking page, which comes with the checkout screens after #111. When the guest is back, `GET /api/bookings/:code?check=1` asks the server to verify the open payment with Paystack (at most every 20 seconds), so a slow notice doesn't keep them waiting; only the server's check or notice marks anything paid. System → Payments card 6 now pays its test booking this way. `POST /api/payments/initialize` and `GET /api/payments/verify/:ref` stay as sys-admin console tools.
- **Why:** TRD Payments steps 1 and 2; D23 kept initialize admin-only until checkout could compute the amount from a booking. Reusing an open checkout and serialising taps on the booking row is what stops a double charge from a double tap on a slow phone; the late-payment and overpaid refunds (D71) are the backstop.
- **Replaces:** D23's "admin-only until slice 3" for guests: guests pay through the booking route; the console endpoints keep D23's rules.

## 2026-12-06 — D74: The trip card has its own signed link and shows nothing private
- **Decision:** Plan it with your group (#287, D66) shares `/t/<code>.<signature>`, signed with a key derived from the auth secret for this purpose only, so it can't open the booking page or pay, and the booking's link can't open it. It exists once the booking is booked (awaiting the partner, confirmed, balance due, paid or completed) and stops working 60 days after the trip. The card (`GET /api/trips/:token`) shows the occasion, Growth's title and invite line for it when set (`theme.content.share`: `title`, `invite`, `cover`), the date, the stops at their times (the departure booked, else the planner's layout) with their meeting points, where and when to meet, Directions and Add to my calendar. It never shows names, contact details, the group size, amounts or payment state, is `noindex`, and sends no referrer. The cover is `share.cover`, else the first stop's photo, and is the link's preview image. Counting taps per occasion waits for #275's tracking (#320); shared links carry `utm_source=whatsapp&utm_campaign=group-plan`.
- **Why:** The card goes to everyone in a WhatsApp group, including people the organiser hasn't told about the price. A separate key keeps a forwarded card from becoming a way into the booking.
- **Replaces:** Nothing; makes D66's trip card exact.

## 2026-12-06 — D75: A product's own terms give the guest back what the partner doesn't keep; a cancellation refunds what was paid above what's kept
- **Decision:** A product's own cancellation terms (`product.partner_cancellation`, D62) are entered on its catalogue page as the partner's Schedule A steps (at least N days before, the partner keeps P%; a step for 0 days is required). Guests see them as refund tiers where each step refunds 100 − P% (`ownTerms()`), on the product's page, in the planner's "What happens when you book" note and on the Book sheet ("Riverside lunch has its own terms: …"), beside the occasion's terms for the rest of the day. A guest's cancellation keeps, line by line, the share its terms keep (the product's own, else the booking's policy), rounded up to the pesewa, and refunds whatever the guest paid above the total kept, rounded down (`cancellationRefund()`); a deposit smaller than what's kept refunds nothing and nothing more is asked. The seller named on the Book sheet, product pages and the booking page is configuration (`NUXT_PUBLIC_SELLER_NAME`, default "82Brands, Accra").
- **Why:** D9 says guest terms are never more generous than what the partner's terms let us recover; refunding exactly what the partner doesn't keep holds that line by line, and keeping per line lets one stop with short terms sit in a day under the 14 and 7 days. Copying the terms onto the booking and applying them in refunds is the booking server's (#323).
- **Replaces:** Nothing; makes D62 exact.


## 2026-12-06 — D90: The feature map names every feature, where it lives and what proves it
- **Decision:** `docs/feature-map.md` has one row per thing a guest, account holder, host, partner, tester or sys-admin can do, with a stable ID (G3, S7…), its routes, its manual section, the checks that prove it (a smoke step, a script the smoke test runs, a unit test) and its test-plan sections. Agents, testers, issues and pull requests name features by these IDs. `tests/unit/docs/feature-map.test.ts` fails when a page or `/api/v1` route has no row, or a row names a route, manual section, script, unit test or smoke step that doesn't exist. A row proved only by "the page renders" (a new smoke step that opens every such back-office page) or by nothing is listed under Gaps with an issue (#337, #338, #339, and #49 for the starter's pages). A pull request that adds or changes something a person can do updates its row.
- **Why:** #331. Testers, agents and Josh were naming the same thing differently, and nothing showed which features no check covers. The map also feeds the in-app manual (#332) and the verify skill (#330).
- **Replaces:** Nothing.

## 2026-12-06 — D91: The in-app manual is served by our own API from docs/manual, without Nuxt Content
- **Decision:** Help in the back office (`/admin/<org>/help`) and the Test Lab (`/lab/help`) shows `docs/manual/*.md`, still the only place the manual is written. The files are bundled into the server at build time (Nitro server assets, not public files), rendered to HTML with `marked` (now a direct dependency; it was already installed with Nuxt UI) and served only through `GET /api/manual` and `GET /api/manual/:slug`. The view uses Nuxt UI's `Page*` components, a vertical navigation, "On this page" and search in a command palette, following the Docs template's layout. A "?" on each back-office page, /lab and the report screen opens the section the feature map's Manual column names for that route (D90). Guest pages get none of it; guest help is #334.
- **Why:** #332. `@nuxt/content` would add a public query endpoint (D27 would need it locked down), SQLite at build and run time on Railway, and weight; its content components need it, but the `Page*` components and the command palette don't. Building from the repository's own files keeps one source and needs no database.
- **Replaces:** The sidebar's "Help & Support" link to the starter template's GitHub page, now Help.

## 2026-12-06 — D92: Manual pages name their readers; sys-admin pages are never shown or linked to anyone else
- **Decision:** Every manual page starts with `title`, `order` and `audience` (`tester`, `host`, `partner`, `sys-admin`) frontmatter. Sys-admins read every page; a tester (anyone with a Test Lab tester row, any status) reads tester pages; a member of a host or partner organisation reads host or partner pages; signed out gets 401. A page with no audience is for sys-admins only. A page a reader may not read is 404, the same as a missing one, and links to it in pages they can read become plain words. The payments console, platform switches, security, audit log, themes, guest site, guest app, payment terms and Test Lab admin pages are sys-admin only. Testers' own pages come first: running a round, reporting a failure with evidence, and pay.
- **Why:** #332 must not expose sys-admin pages (payments, platform switches, security) to testers or signed-out visitors. Filtering on the server, per page, keeps the manual one set of files while each reader sees only theirs; failing closed means a forgotten audience hides a page rather than leaks it.
- **Replaces:** Nothing.

## 2026-12-06 — D93: What's new comes from docs/releases.md at build time, with Unreleased and Retest
- **Decision:** A "What's new" page in the back office (`/admin/<org>/whats-new`, in the menu above Help) and the Test Lab (`/lab/whats-new`) shows `docs/releases.md`, bundled into the server at build time and served by `GET /api/whats-new` with the manual's readers (D92), using Nuxt UI's `ChangelogVersions` and `ChangelogVersion`. `## Unreleased` sits on top as "On the test site now". A pull request that changes something a person can do adds its line under Unreleased, in a group whose label line carries `<!-- for: … -->` naming its readers (none means sys-admins only), and lists its test-plan sections under **Retest**, which testers see first as "Test again". The release pull request turns Unreleased into the version's section. The template's GitHub-releases source is not used.
- **Why:** #333. Build time keeps working when the repository goes private on 1 January (D73), with no token and no rate limit; `release.yml` already publishes the same notes to GitHub releases (D29). Testers need to see what changed and what to retest; hosts shouldn't see platform notes, so groups fail closed like manual pages.
- **Replaces:** D29's release notes written only at release time: they now build up under Unreleased with each pull request.
