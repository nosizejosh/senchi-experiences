# CLAUDE.md — Show Up And Go (repository `senchi-experiences`)

Themed booking and experiences platform; Senchi Retreat in Ghana is its first host and keeps its own name. Phase 0 live by 28 Feb 2027.

## Commands

```bash
npm ci --legacy-peer-deps   # install as CI does; plain `npm ci` fails on the lockfile
npm run dev          # dev server
npm run build        # production build (must pass before merging)
npm run lint         # ESLint: errors fail, and warnings may not rise above the ceiling in package.json (#262); lower it as they go
npm run test:run     # unit tests
npm run db:generate  # generate drizzle migrations
npm run db:migrate   # apply drizzle migrations
node scripts/ai-test.mjs --desk all   # the AI desks' test sets with a real model (needs its key): pass rate, wrong prices, cost (D436)
node scripts/ready.mjs <pull request>  # before marking it ready: suite, lint, docs guard, trial merges; its lines go in Proof (#964)
```

## Before any task

**Start from today's `develop` (#851):** `git fetch origin develop`, then branch from `origin/develop`. A session's clone can be hundreds of commits behind.

1. Read `docs/decisions.md` (D1 to D213) and `docs/decisions/` (D214 onward, one file each; `ls` it) and the doc for the area you are changing: `docs/PRD.md`, `docs/TRD.md`, `docs/build-plan.md` (approved in D14; the Claude Doc drafts are superseded). Before touching auth, the database connection, deployment or payments, also read `docs/learnings.md` and its entries on that area (`node scripts/learnings.mjs <words>`).
2. If the code needs to differ from a decision or doc, add a dated entry in the same pull request: a new file `docs/decisions/D<n>-<short-title>.md` (D214; `docs/decisions.md` stops at D213) (decision, why, what it replaces). Never change course silently. Numbers are unique and in order; one reserved by a pull request that merges late goes in its place by number (docs guard, D87).
3. The docs guard fails any pull request that touches schema, seeds, pricing, policies or payments without a `docs/` change.
4. **Git flow (D28, `docs/code/18-git-flow.md`).** Branch `feature/<issue>-<name>` from `develop` and open the pull request into `develop` (the docs guard fails anything else into `master`); releases go `release/X.Y.Z` → `master`, urgent fixes `hotfix/X.Y.Z` → `master`. Make small single-purpose commits (each builds and passes tests; docs in their own commit). Pull requests are merged with a merge commit, never squashed. Josh merges on GitHub, once the status **All checks passed** is green (D357, `scripts/merge-gate.mjs`). This session cannot merge, tag, publish releases or change repository settings (GitHub refuses them); those are Josh's clicks or GitHub Actions. Releases: open `release/X.Y.Z` → `master` with the version bump and a `docs/releases.md` section; `release.yml` tags, publishes and back-merges (D29). A pull request that changes something a person can do adds its own file, `docs/unreleased/<issue>-<short-title>.md` (D379), in groups whose `<!-- for: … -->` names its readers, and the test-plan sections testers can run under **Retest**; the release pull request moves them into `releases.md` (D93: the app's What's new). The docs guard fails a ready pull request that changes pages, components or server routes, names a test plan and adds nothing to `docs/unreleased/`, unless its What's new line says "no person-facing change" (D142).
5. **GitHub's minutes are a fixed allowance, so GitHub runs little and you run the rest (D522).** Open a pull request as a draft (`-F draft=true`): a push runs nothing. Marking it ready (`POST /repos/{owner}/{repo}/pulls/{n}/ccr/ready_for_review`) runs the docs guard and the migration guard once, and **All checks passed** wants their pass and `node scripts/ready.mjs <n>` green in Proof, its lines pasted as it prints them.
   CI (lint, build, unit tests) runs only on the label `tip` (a chain's last) or `smoke`, and the **full smoke test** (`.github/workflows/smoke.yml`, about 155 minutes) only on `release/*`, `hotfix/*` and the label `smoke`, which is Josh's to ask for; nothing runs on a push to `develop` but the migrations. So never mark ready without `ready.mjs` green, run the smoke steps for what you changed (`node scripts/smoke-step.mjs`) and put them in Proof, and push after ready only to fix a finding, in one go: make it a draft first (the same address, `…/ccr/convert_to_draft`) and ready again after, or nothing answers for the new commit.
   A new smoke step names its group in its `if`, and runs where any file it reads is written (D233, D400, D424). When you fix a bug the smoke test missed, add a check for it to the smoke test and a new file in `docs/learnings/` in the same pull request (D487: never add to the front page or to another entry).
   **Done means proven (D86).** Mark a pull request ready only with the template's **Proof** filled in: the commands you ran with their result lines, red-first evidence, phone and laptop screenshots for UI, and the test-plan sections run on the production build with the pass count. "Tests pass" is not proof. **Red first:** when a fix adds a check, revert the fix, run the check, paste its failing line into Proof, then restore. The docs guard fails a ready pull request whose Proof is empty or the placeholder (docs-only pull requests are exempt).
   **A second pair of eyes (D89).** Before marking a feature or one-way-door pull request ready, run `.claude/skills/verify` (production build, each role, screenshots) and `.claude/skills/fresh-review` (a reviewer that sees only the diff, the issue, this file and the decisions); fix or answer its findings and report them in Proof's "Fresh review" line (the docs guard checks it). Skip both for chores and docs-only pull requests. Hard bugs: `.claude/skills/diagnosing-bugs`.
6. Migrations apply to Supabase automatically when `develop` changes (`migrate.yml`, D29); never ask Josh to run them. Migrations must keep the old code working (add, don't rename); the migration guard fails drops, renames, retypes and truncates, and a new journal entry whose `when` isn't later than every one on the base branch (D345: a migration merged after a later-made one is otherwise skipped without a sound; after merging, set its `when` to a later time), or whose number or parent snapshot doesn't follow the entry before it (D424). After `db:generate`, run all migrations on an empty database before opening the pull request.
7. Reproduce production problems locally with the production build before changing code (`docs/learnings.md`, last section). Don't fix from logs alone.
8. Josh works on Windows (PowerShell; WSL there has no network). Give him browser steps, Sourcetree steps or PowerShell commands, not bash.
9. **Work is tracked in GitHub Issues (D26).** In a Claude Code session `gh issue view` and other GraphQL calls are refused: read with `gh api repos/nosizejosh/senchi-experiences/issues/<n>`. Start from an issue in the current slice's milestone; put "Closes #n" in the pull request. Open a `bug` issue for any bug you find before fixing it, and a `later` issue for anything you defer. Don't keep status in docs or chat.
10. **Docs follow the code.** `docs/README.md` is the index. A pull request that changes how something works for a user updates its `docs/manual/` page and its row in `docs/feature-map.md` (D90: every page and `/api/v1` route has a row; a unit test checks it). Manual pages start with `title`, `order` and `audience` frontmatter and are the app's Help (D92, `docs/code/36-in-app-manual.md`); a new back-office page gets `<HelpButton />` in its navbar; one that changes how the code works updates `docs/code/15`–`17` (or adds a numbered file). Explanations go in docs, not only in chat or PR descriptions.
11. **Security baseline (D27): read `docs/code/16-security-baseline.md` before adding any route or page.** Every API route authorises on the server first; restricted pages are refused by the server; never expose `account`, `session`, `jwks` or `verification`; add signed-out and wrong-role checks to the smoke test.
12. **Test plans live in the repository (D156 to D159).** The master test plan is `docs/test-plans/<area>.md`, one file per area, shown in the app: testers read their tests in /lab and sys-admins the whole plan in System → Test Lab, loaded from the deployed files (nothing is pasted). When a pull request gives people something to try, it adds or changes its tests there in the same pull request (a new area is a new file): `## 0. Test data` for what to set up, then sections `## A. Name`, `## B. …`, and tests `### A1. Short title · 5 min · guest` with **Steps:** (what to do, with the test data) and **Expected:** (the exact result); access is `guest`, `backoffice` or `sysadmin` (format: `docs/test-plans/README.md`). Cover every scenario: each occasion or role, failure and empty paths, saving and reloads, back office changes mid-flow, and whole journeys across screens. Work the expected results out by running the code (layouts, prices, parsers), never by hand; that is how flow bugs surface before Josh tests. Josh and testers report failures by number, so keep section letters and test numbers stable once published: add new tests at the end of a section, run `node scripts/test-plan-numbers.mjs`, and keep a test that goes as `### A3. Title · retired` (the unit test fails a reused or missing number). Every pull request fills in the template's **Test plan sections** (the file, its new sections and its changed sections, or "none"; the docs guard checks it and that the file changed): paid testers' rounds are assigned from it (D64). Never write a test plan as a Claude Doc.

The older files in `docs/code/`, `docs/implementation/` and `docs/migration/` come from NuxtLayersStarter. Where they mention billing, Stripe, Polar or subscriptions, they no longer apply.

## Working efficiently (Josh, 6 Dec 2026)

- One small batch of issues per chat; start a new chat when a batch is done or replies slow down. Status lives in GitHub issues and pull requests, so a new chat needs no hand-over beyond the next issue numbers.
- **A chat's start prompt reserves its numbers (#763):** the decision (D<n>) and migration numbers it may use. The chat uses only those and lists the ones it used in its pull request's **Decisions** line; if it has none, or needs more, it asks Josh before writing one. Drizzle applies only migrations whose journal `when` is later than the last one a database ran, so one that merges after a later-made migration needs a new `when`, or it is silently skipped. A migration number is a count, not a name (D424): the Site chat renumbers a chain to its merge order (`scripts/migration-renumber.mjs`), so never name a migration by its number in code.
- `ready.mjs` checks the code before ready, CI again at a chain's tip, and the full smoke test the running site on releases (D522). Locally, build and run only the checks for what you changed (the smoke step or script that covers it); run Lighthouse and axe only when guest UI changes; don't rebuild the whole CI database and suite for every pull request.
- Keep pull request descriptions, replies and docs short and to the point. Add a test-plan section only when Josh has something to try.
- **Retro at the end of each batch (D87):** `.claude/skills/retro`. Each correction Josh made becomes a check, or the chat says why it can't.
- **The Site chat chains a batch (D424, #1395):** `.claude/skills/merge-chain` and `scripts/chain/`: one merge order, migrations renumbered to it, the tip verified here (the whole suite, lint, type slips, migrations on an empty database, the build, every check the batch touched on that build), the note on every pull request. Whichever chat is asked for a merge order, a chain or the next batch is the Site chat for that ask: it follows that skill and `docs/code/96-site-chat.md` (its work and the rules it holds the line on) and needs no hand-over beyond the open pull requests; no chat is named or introduced.
- **Every chat starts itself (#763):** this file is read by every chat that builds, so nothing here has to be pasted. A first message that is only a slot ("S2", "G7") or an issue number means: read the newest `claude/site-batch-*-start-prompts.md` in the claude.ai project (Growth's batches have their own doc there) and take that slot's prompt, its issues and its reserved numbers as the task; if its issues already have a branch or an open pull request, say so and ask Josh which to continue. A message that names issues takes its numbers from the issue and the batch doc, or asks.
- Model: Sonnet is enough for routine chores (lint, merges, small fixes); use Opus for design, hard bugs and new features. Josh switches models; Claude can't, but says when a task would suit the other one.

## Critical rules — read first

**Guest pages stay fast and accessible: hard bars, never lowered (D52, D53).**
Every guest page scores at least 90 for Lighthouse performance (phone profile, median of three runs), 95 for accessibility and 100 for SEO where indexable, with no axe problems, and the first page downloads under 200 KB of compressed JavaScript. The full smoke test fails anything below these (D522 says when it runs), and a failing gate is fixed in the page, never by lowering a bar, skipping a page or adding a retry. Before opening a pull request that touches guest UI, run `scripts/axe-check.mjs` and `npx lhci autorun` on the production build (`docs/code/30-quality-gates.md`). Keep the patterns that got us here: guest pages render without Nuxt UI's `<UApp>` and stylesheet (#243), so no Nuxt UI components, `useToast()` (use `useGuestToast()`) or Nuxt UI colour utilities in guest files; no `useI18n()` or `$t()` in guest files either (vue-i18n loads only in the back office, D58, `docs/code/32-i18n.md`; use `useSiteLocale()` for the language); leave headroom (about 93 locally, `docs/code/30-quality-gates.md`); reading sections that need no JavaScript as `hydrate-never` components (#248), stylesheets inside the page, never a new `<link rel="stylesheet">` the browser fetches before first paint (#252), heavy or below-the-fold pieces as `Lazy…` components (with `hydrate-on-interaction` or `hydrate-on-visible` only where a first tap can't be lost), no new global plugins or middleware that import big libraries at the top, server-rendered headings and first content.


**The browser never marks anything paid:** only the server, after re-verifying with Paystack (`tests/unit/platform/browser-never-paid.test.ts`).

**NEVER open, print or copy any `.env` file or secret.**
If you need to know which env vars exist, read `.env.example`.

**Amounts come from the server, never the request.** Guest unit prices come only from `guestPricePesewas()` (D35). Until slice 3 the payment test endpoints are admin-only (D23); guest checkout must compute the amount from the booking.

**The content security policy forbids eval and other sites' scripts** (D109; `csp-check.mjs` in the smoke test). Import `z` from the shared util, never `zod`.

**The platform's name comes from `siteBrand()` (server) or `useSiteBrand()` (pages), never written in code** (D355, `site-brand.test.ts`): `name` where there is room, `short` in texts and tight places; never test which brand it is.

**A model is asked only through `askDesk()`** (D435, `docs/code/72-ai-gateway.md`; `tests/ai/one-door.test.ts`), for a named desk and with only the tools on its list. Text written by someone else (a page, a message, a partner's words) goes in `outside`, never in the question (D437). A changed prompt is a new version's file, and its desk's test set passes first (D436).

**What happens is written with `trace()`** (D402, `docs/code/69-traceability.md`): ids, codes and amounts; a reason or an error someone typed goes beside the event by itself (D427). Never search the log to decide something: give it its own state.

**No guest contact details in logs, audit logs or stored webhook payloads** (the smoke test greps the server log for its guests).

**Business rules are settings with sensible defaults (D267, #650).** An amount, percentage, time window, limit or choice the business could want different is a setting (today's value as the default, bounds on the server, two-step sign-in, a reason, audited, applied forward), never a number in code; fixed guarantees that keep money, data or the law safe stay code (D193). List each in `docs/code/55-business-rules.md`.

**A business limit is read from the rulebook by its id, never written as a number** (D430, `docs/code/71-rulebook.md`): `ruleLimits('R5')` on the server; `rulebook.test.ts` fails an id that isn't registered.

**One-way doors** (money, messages, destructive migrations, deletes, publishing, auth, secrets) have hard blocks and Josh's review: `docs/code/35-one-way-doors.md` (D88; the docs guard labels them, `one-way-doors.test.ts` and the smoke test prove the blocks).

## Platform, tenants and partners (D24) — read before any schema work

- One app owned by 82Brands (the seller of record): engine, back office, and guest site/PWA.
- Organisations have kind flags: `is_platform` (82Brands, slug `82brands`), `is_host` (tenants such as Senchi Retreat), `is_partner` (Dodi World and others). `partnership` links a host to each partner. One business can be both.
- **Platform role** `user.role = 'sys-admin'` (only value besides `user`): System pages, `/api/admin/*`, creating organisations. Check with `isSystemAdmin()` / `requireSysAdmin()`.
- **Tenant roles** `member.role = owner | admin | member` per organisation: check with `requirePermission()`; never use `user.role` for tenant access. `scout` (D441) is in the organisation but not on its team: the shared guards refuse it, and a query on `member` that decides who may read adds `onTheTeam` (`docs/code/74-scouts.md`).
- **Every tenant-owned table gets `organization_id` and RLS policies on membership.** Themes and policy presets are platform-wide. Catalogue tables and the rules the database enforces: `docs/code/20-catalogue-schema.md`. Add each new tenant table to `scripts/rls-cross-tenant.mjs`; `tests/unit/schema/rls-coverage.test.ts` fails a tenant table without RLS. Bookings belong to the host; booking lines name the supplying organisation; payouts go to organisations.
- Sign-up is invitation-only unless `NUXT_TENANT_SIGNUP_ENABLED=true`; enforced in Better-Auth's `databaseHooks.user.create.before`. A business that signs itself up is no host until a sys-admin approves its application (D291, `server/utils/orgApplications.ts`).
- Join history (D25): `joined_as`, `joined_via`, `created_at` are written once and never changed (`joined_as` follows an application until it is approved, D292); change kinds only through `setOrgKinds()` (stamps `host_since`/`partner_since`, audits). Partner → host requests: `org_kind_request`, decided in System → Organisations.
- One login per person; menus follow the organisation in the URL (`useOrgProfile()`, `GET /api/org/profile?slug=`). System shows only in the platform organisation for sys-admins.
- The System panel scrolls (#78); pages under `/admin/[tenant_slug]/system/` need no scroll wrapper. After any dashboard UI change, run `scripts/ui-sweep.mjs` at laptop and phone sizes.

## Auth (Better-Auth 1.7) — known traps

- Platform role is `sys-admin` only (D17, D24). Check it with `isSystemAdmin()`; the admin plugin defines and trusts only it.
- `secondaryStorage` is set, so: rate limiting must stay `storage: 'memory'` (D21), and sessions must stay `storeSessionInDatabase: true` (D22). Changing either broke staging.
- Bootstrap (`server/plugins/bootstrap.ts`) creates the first admin, keeps super-admins at `sys-admin`, and ensures the platform organisation `82brands` with them as owners (D24). Signed-in users land on their first organisation's `/admin/<org-slug>`.

## Layer architecture

```
nuxt.config.ts extends: [
  layers/themes,         # theme look tokens, re-skinning, theme pages, interest sign-up (docs/code/21, 22)
  layers/catalogue,      # public product and partner pages (docs/code/22); catalogue admin, pricing (docs/code/23, D35)
  layers/booking,        # booking submit, holds, the guest's signed link (docs/code/34, D69); channel calendars (docs/code/66, D316)
  layers/payments,       # Paystack hosted checkout
  layers/dashboard,      # admin/app shell
  layers/inbox,          # Inbox: guests' WhatsApp chats that need a person (D302)
  layers/customers,      # the Guests page and list (the folder keeps its old name; address /guests, D140)
  layers/settings,       # user/org settings
  layers/system-maintenance,
  layers/files,          # S3/R2 file manager
  layers/testlab,        # Test Lab: paid remote testers, plans, /lab (D64, docs/code/33)
  layers/groups,         # shared trip plans /g/<code>: votes, comments, organisers (D160, D161, docs/code/44)
  layers/trails,         # AR treasure trails /trail/<product>, their editor and clips (D306, D307, docs/code/56); Go hunts /hunt/<plan code> (D383, D386, docs/code/67)
  layers/around,         # People around /around/<booking code>: what guests are up for, open tables, a chat after a yes (D384, D387, D388, D409, docs/code/68); off, and on the live site only once System → Planner has the lawyer's yes too
  layers/organisers,     # tour organisers /o/<slug>, /organise; shared plans open to join by link (D415 to D418, docs/code/70); off by default
  layers/field,          # scouts /scout/<organisation>: areas, prospects, visits, packs, all with or without signal; System → Scouts (D441 to D444, docs/code/74); the call and the test of a sent pack, System → Packs to check (D456, docs/code/78); the atlas, every experience we know of, System → Atlas (D453 to D455, docs/code/77), and leads for it, only a person's yes makes one an entry, System → Atlas leads (D499, D500); starter places, open data scouts prove into our own and no guest sees, System → Starter places (D482, D483, docs/code/84); spotters' tips by WhatsApp and what they earn, System → Tips (D507 to D509, docs/code/92), off by default; the guide, the atlas's public pages /guide, and Tell me when (D514 to D516, docs/code/95), off by default
  layers/tripdays,       # Trip days: the board for whoever is on duty, the duty roster and calls, drivers; incidents, their runbooks and the emergency numbers (D474 to D477, docs/code/82)
  layers/gates,          # the way to a gate: /at/<business>, its photo, pin and words, a link to pin one, a guest's own for their driver; Directions go to the pin (D484, D485, docs/code/85)
  layers/pipeline,       # 82Brands' own leads, their quotes' times, won as Companies (D439, D440, docs/code/73)
  layers/concierge,      # the AI concierge in the planner's talk bar, System → Concierge (D248 to D252, docs/code/53); off unless its switch and key are set; the AI gateway every model call goes through, System → AI desks (D435, docs/code/72)
  layers/activity,       # the one event log, trace(), a booking's history (D402, docs/code/69)
  layers/messaging,      # WhatsApp: templates, notices, partners' Yes/No, chats (D299 to D302, docs/code/58), come-back messages (D510, D511, docs/code/93); off unless its switch and settings are there
  layers/rules,          # the rulebook: business limits as numbered rules R1…, System → Rules (D430, docs/code/71); System → Control room and the risk register (D446 to D448, docs/code/75); System → Channel cost, ad campaigns against their product (D501, D502, docs/code/90)
  layers/ops,            # the ops API for desks outside the app: a token each, reads and drafts only, System → Ops access (D497, D498, docs/code/89); off by default
  layers/auth            # Better-Auth (must be last)
]
```

Colours, type, spacing and radius come from the design system (D36): `layers/themes/design/tokens.json` → `node scripts/design-css.mjs` → `--ds-*` variables and `ds` utilities. Mode is `data-mode` on `<html>` (`guest`, `backoffice`, `partner`); `data-theme` stays the occasion (docs/code/25). Guests see the platform brand; host branding is a paid add-on for later (D38, #142).

New domain layers (Steps 6+): `seo` (`themes`, `catalogue`, `booking` and `messaging` exist). Re-skin guest pages with `useThemeSkin()` or `<ThemeScope>`; never hard-code a theme colour. Guest pages use `definePageMeta({ layout: 'guest', auth: false })` and only public APIs; they never show net rates, drafts (except a sys-admin `?preview=1`) or placeholder partners (docs/code/22).

## Product direction (D31, D33, D34, D36, D37, D40) — read before any guest-facing or API work

- **World-class guest experience (D33, epic #109).** Conversational and voice-ready, fun, theme-driven, beating Airbnb for experiences. Design first: concept screens on a Claude Design canvas for Josh to pick (#110), using the frontend-design skill, before building guest UI. The speed and accessibility bars in Critical rules apply to every guest change.
- **Agent-ready (D34, epic #116).** Every public page carries JSON-LD and answer-first text. Public data goes through the versioned `/api/v1` with an OpenAPI spec (`docs/code/31-public-api.md`): add fields through `apiV1.ts` only, additive within v1. Agents book by quote, then hold, then a payment link the human pays. Agents never get guest data beyond their own booking.
- **Groups (D31, epic #98).** Split payment, shared plans, rosters in Phase 1. Don't design anything that assumes one payer or one planner per booking.
- **Design direction C and the design system (D36).** Build guest screens from the interim design system (https://claude.ai/artifact/Lmcg6tGJW6YrP8Zv8zjBt5): three modes (guest, backoffice, partner), bright colours as fills only, main buttons in `primary` or the occasion's accent. The guide speaks as "I" (a travel buddy), never "we". Adoption in code: #139.
- **The experience before the experience (D40).** Planning must itself be an experience: no step may feel like a form. The planner (#111) is keep or skip (a deck, with a list for scanning and assistive tech), the day against the sky (a dawn-to-dusk timeline under a boarding pass) and shape it (drag, swap, fill a gap, or say it). Totals always come from the quote engine (D39).
- **Differentiators (D37, epic #127).** AR, voice in Ghanaian languages, live trips, memories and the rest are phased in the PRD. Camera, location and voice are asked for only when tapped and never required to book; heavy features load only when opened.

## Payments layer (`layers/payments/`)

Paystack hosted checkout for guest collections, plus partner payouts (D12): `server/services/payouts` holds the PayoutAdapter interface, Paystack, Flutterwave and PawaPay adapters and per-country routing (Ghana → Paystack). Payouts are off unless `NUXT_PAYOUTS_ENABLED=true`; amounts are integer pesewas; never log keys or phone numbers.

```
server/utils/paystack.ts         initializeCheckout, verifyTransaction, createRefund
server/utils/paystackWebhook.ts  verifyPaystackWebhook (dual-sig)
server/api/payments/initialize.post.ts    POST /api/payments/initialize
server/api/payments/verify/[ref].get.ts  GET  /api/payments/verify/:ref
server/api/payments/webhooks/paystack.post.ts  POST /api/payments/webhooks/paystack (charges, refunds, transfers)
server/api/payments/payouts/index.post.ts      POST /api/payments/payouts (admin only; pays one partner)
server/api/payments/refunds.post.ts            POST /api/payments/refunds (admin only; full or partial)
server/api/payments/events.get.ts              GET  /api/payments/events (admin only; last 25 webhook events)
server/api/payments/payouts/finalize.post.ts   POST approve a transfer held for an OTP (D25); never log the code
server/api/payments/payouts/resend-otp.post.ts POST ask Paystack for a new transfer OTP (D25)
server/utils/requireSysAdmin.ts  admin guard; initialize and verify use it until slice 3 (D23)
server/utils/paystackError.ts    Paystack refusals → 502 with Paystack's message
app/pages/admin/[tenant_slug]/system/payments.vue    System → Payments test console (docs/paystack-test-guide.md)
server/utils/payouts.ts          usePayoutService() from runtime config
server/services/payouts/         types, index (routing, master switch), adapters/{paystack,flutterwave,pawapay}
```

**Amount is always in pesewas** (Ghana cedis × 100, positive integer).
**Reference format:** `<booking-code>-<attempt>` e.g. `SNCH-001-1`.
**Currency:** `GHS`. **Channels:** `['mobile_money', 'card']`.

Webhook dual-signature: `Paystack-Signature` (new, 300 s window) → `X-Paystack-Signature` (legacy fallback).
Notices are stored in `payment_event` (unique `${eventName}:${data.id}`; a refund notice may have no id, D341), answered 200, and processed by the `payments.event` job (`layers/booking/server/utils/settleCharge.ts`, D71). Tests use a stand-in Paystack via `NUXT_PAYSTACK_API_BASE` (test key and localhost only).

## Runtime config keys

| Key | Purpose |
|-----|---------|
| `NUXT_PAYSTACK_SECRET_KEY` | Paystack secret key; a live key works only in production (D132) |
| `NUXT_SITE_ENV` | `production` on production's Railway environment only; with Railway's `master` branch it lets a live key work (D132, `docs/code/42-production.md`) |
| `NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET` | Paystack webhook signing secret (new format) |
| `NUXT_PAYOUTS_ENABLED` | Partner payouts master switch; default false |
| `NUXT_CSP` | Content security policy: `enforce` (default), `report-only`, `off` (D109) |
| `NUXT_PUBLIC_BRAND_NAME` (required), `NUXT_PUBLIC_BRAND_SHORT`, `_URL`, `_CAMPAIGN_URL`, `_TAGLINE` | The platform's brand (D355); receipts wait for the name. `NUXT_APP_NAME` and `NUXT_PUBLIC_APP_NAME` are retired |
| `NUXT_MESSAGES_LIVE`, `NUXT_MESSAGES_ALLOWLIST` | Email to anyone only when live; otherwise super-admins and the allowlist, the rest held in the outbox (D88) |
| `NUXT_PAYOUT_GATEWAY_GH`, `NUXT_PAYOUT_GATEWAY_DEFAULT` | Optional payout gateway overrides: paystack, flutterwave, pawapay |
| `NUXT_DATABASE_URL` | Postgres (Supabase, London region) |
| `NUXT_REDIS_URL` | Optional cache driver from the starter; falls back to in-memory. Not needed in Phase 0. pg-boss keeps its jobs in Postgres, not Redis |
| `NUXT_BETTER_AUTH_SECRET` | Better-Auth JWT secret |
| `NUXT_GITHUB_ISSUES_TOKEN` | Test Lab: opens GitHub issues for accepted tester failures (D64, #283), and corrective actions read the security scan's issues (D478); optional |
| `NUXT_GROUP_JOIN_CODE` | Shared trip plans: an SMS code to start or join (D161); default `true`, `false` turns it off |
| `NUXT_CONCIERGE_ENABLED`, `NUXT_CONCIERGE_API_KEY` | The AI concierge (D250): on only with both; off, the planner is unchanged |
| `NUXT_CONCIERGE_PROVIDER`, `NUXT_CONCIERGE_MODEL` | `anthropic` and `claude-haiku-5-5` by default; set to the model test's winner (D252). `NUXT_CONCIERGE_API_BASE`: a stand-in model, localhost outside production only |
| `NUXT_HELP_ASK_ENABLED` | Ask Help in the manual (D269): on only with this and the concierge's key; its cap and who is offered it in System → Concierge |
| `NUXT_CHANNEL_TEST_BASE` | Tests only: a stand-in Airbnb on localhost for `scripts/channel-check.mjs` (D316); ignored in production |
| `NUXT_PLACES_MAPBOX_TOKEN`, `NUXT_PLACES_GOOGLE_KEY`, `NUXT_PLACES_OSM_SEARCH_URL` with `NUXT_PLACES_OSM_ROADS_URL`, `NUXT_PLACES_GEOAPIFY_KEY` | Map companies for places and roads (D467, `docs/code/79-places.md`); one answers only once chosen in System → Planner, otherwise our own list does |
| `NUXT_WHATSAPP_ENABLED` and the other `NUXT_WHATSAPP_*` | WhatsApp (D299): on only with the switch, the token, the phone number id, the app secret and the verify token; off, messages go by SMS and email (`docs/code/58-whatsapp.md`) |
| `NUXT_CONCIERGE_WHATSAPP_ENABLED` | The concierge answers guests who write on WhatsApp (D302); off, a person does |
| `NUXT_META_ADS_TOKEN`, `NUXT_META_ADS_ACCOUNT_ID` | Meta's Marketing API (D502): what our ad sets spent, and pausing one; asked only with both and Channel cost on. Without them it works on typed spend. The token is never shown or logged |
| `NUXT_ATTENTION_EMAILS` | Who is emailed when money needs attention (D83, #313); comma separated; defaults to `NUXT_SUPER_ADMIN_EMAILS` |
| `NUXT_ATTENTION_PHONES` | The same alerts by WhatsApp or text, up to five numbers (D339, #715); empty: email alone |

Full list: `.env.example`.

## Tech stack

- **Nuxt 4** + **Nuxt UI 4**, Better-Auth 1.7.x, Drizzle ORM 0.45.x (Postgres/Supabase)
- **vue-i18n 11** in the back office only, installed by `BackofficeShell`; no `@nuxtjs/i18n` (D58). English only until #130
- **Vitest** for unit tests, plus the CI smoke test against the production build, which also runs axe and Lighthouse on every guest page (D52, `docs/code/30-quality-gates.md`), the offline exit test on the planner (`scripts/offline-check.mjs`, #31) and guest flow checks (`scripts/flow-check.mjs`, #257; add one when a flow bug gets past the smoke test). No other end-to-end browser tests yet
- **Node 22** (pinned in `engines` and `.nvmrc`)
- **Railway** hosting (EU), **Cloudflare** CDN, **Supabase** Postgres (London)

## Booking state machine

```
requested → quoted → awaiting_payment → awaiting_partner
         → confirmed → balance_due → paid → completed
         → cancelled | refunded | expired
```

## Planning docs

Source of truth: `docs/decisions.md` and `docs/decisions/`, `docs/PRD.md`, `docs/TRD.md`, `docs/build-plan.md`. Also `docs/learnings.md` and `docs/learnings/` (what tripped us) and `docs/paystack-test-guide.md`. Earlier Claude Doc drafts, superseded by the repository versions:


- Site plan: https://claude.ai/artifact/UWeHMXaMcSBdjpmM7LJ69j
- Phase 0 PRD: https://claude.ai/artifact/QhL8Utpo2JajBvPkx8M9EZ
- TRD: https://claude.ai/artifact/25t7LzfDaLAcgMr6v27AKg
