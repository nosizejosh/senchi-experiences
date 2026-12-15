# Learnings: what tripped us and how we fixed it

Read this before changing auth, the database connection, deployment or payments. Each entry gives the symptom you would see, the real cause, the fix, and how it is now caught. Decisions are in `decisions.md`; this file is the history and the habits behind them.

Newest at the bottom of each section. Add an entry in the same pull request as any fix for a bug that cost more than an hour, or that unit tests did not catch.

## Habits that would have saved most of the time

1. **Reproduce a production problem locally with the production build before changing anything.** On 28 Nov we spent most of a day fixing real but secondary bugs one Railway log at a time. Running `npm run build` and `node .output/server/index.mjs` against a local Postgres showed the actual error in minutes. How to do that is at the end of this file.
2. **Unit tests passing and the build passing prove little about the running server.** The smoke test (`.github/workflows/smoke.yml`, D21) runs the real server against a real database on every pull request. When a bug gets past it, add a check to the smoke test in the same pull request.
3. **Read the library's actual source when behaviour surprises you.** Better-Auth's options changed meaning between versions. `node_modules/better-auth/dist` showed the cause each time; guessing from the docs did not.
4. **Every pull request that adds a file in `supabase/migrations/` needs `npm run db:migrate` against Supabase before it is merged** (D18). Railway deploys on merge, and new code meeting the old schema fails at sign-in. Write migrations so the old code still works with the new schema (add columns, don't rename them), so applying them first is always safe.

5. **Test against a fresh database as well as an upgraded one.** A migration's backfill can make an upgraded database look right while new installs are wrong (D25: the bootstrap's 82Brands organisation joined as "host" on fresh databases only). The smoke test starts from an empty database; locally, create a second database and migrate it from zero.

## Setup and CI

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| CI never ran on any pull request | Workflows targeted `main`; the default branch is `master` | Workflows target `master` (PR #2) | CLAUDE.md states the branch |
| Server crashed at start: `PgBoss is not a constructor` | pg-boss 12 has no default export | `import { PgBoss } from 'pg-boss'` (PR #5) | Unit test `pgboss-import.test.ts` |
| Server crashed at start: cannot find `@opentelemetry/api` | pg-boss needs it as a peer dependency, and `npm install --legacy-peer-deps` skips peers | Added as a direct dependency (PR #5) | Smoke test (server must start) |
| Smoke test failed with exit 127 on `drizzle-kit` | `NODE_ENV=production` at install time makes npm skip devDependencies | Set `NODE_ENV=production` only when starting the server (PR #11) | Smoke test itself |
| 26 "must not contain" checks in the smoke test could never fail (#253) | They were written `! grep …`, and bash's `set -e` ignores a failed command negated with `!` (the run carries on) | A `nogrep` helper in each step that returns 1 on a match; run against a fresh, seeded database, all 26 pass, so nothing was hiding behind them. Never write `! cmd` as a check; use `nogrep`, or `[ "$(grep -c …)" = 0 ]` | Found while adding a check for #252; a deliberate match now fails the step |
| Pull requests marked ready on "tests pass", with checks that only repeated the code (#327) | Work that looks done was taken as done; a check written after its fix was never seen to fail | Proof section in every pull request, and red first: revert the fix, run the check, paste the failing line (D86) | Docs guard (`scripts/pr-guard.mjs`) fails a ready pull request with an empty or placeholder Proof |
| Decision numbers clashed twice on 6 Dec (D65/D66, D68–D71) | Parallel chats each took "the next number" from their own branch | Numbers unique and in order, gaps allowed for open pull requests (D87) | Docs guard (`scripts/pr-guard.mjs`) and `tests/unit/platform/pr-guard.test.ts` |
| Two feature-map rows both became G24, and develop's unit tests went red after both merged (#368) | Each pull request passed against the develop it was tested on; neither saw the other's row. The same race as decision numbers (D87), but the test runs only in CI | Renumbered to G25. Merge the second of two pull requests that add IDs only after updating it from develop; GitHub's "Require branches to be up to date before merging" would enforce it | `tests/unit/docs/feature-map.test.ts` (`IDs are unique`), on the merged pull request |
| Lint warnings could grow while errors stayed at zero (#262) | Warnings never fail a run | `npm run lint` uses `--max-warnings` at today's count; lower it as #262 lands (D87) | CI lint step |
| Rules such as "the browser never marks anything paid", "features go into develop", "name the test plan sections" held only while remembered | A line in CLAUDE.md can be read and skipped | Each became a check; CLAUDE.md names it (D87) | `browser-never-paid.test.ts`; docs guard (base, Test plan sections) |
| A guest's phone or email could reach the server log unnoticed | Nothing looked at the log for contact details | The smoke test greps the server log for the phones and emails of the guests its checks create (D87) | Smoke test, "No guest contact details in the server log" |
| Any organisation owner could delete their organisation, 82Brands included (found for #329) | `DELETE /api/org/delete` and Better-Auth's organisation delete had no kind check; only bookings' `on delete restrict` stood in the way | Better-Auth's delete switched off; ours refuses 82Brands, hosts and partners (D88) | Smoke: both deletes refused, organisations still there; `one-way-doors.test.ts` |
| Staging could email any address the code chose | Resend sent whenever a key was set | The outbox: unless `NUXT_MESSAGES_LIVE=true`, only super-admins and `NUXT_MESSAGES_ALLOWLIST` get mail (D88) | `one-way-doors.test.ts`; smoke: a reset email to a user not on the list is held |
| The agent that built a change was the only one to judge it (#330) | It knows what it meant and reads that into the code | A fresh review with only the diff, the issue, CLAUDE.md and the decisions; a verify run on the production build (D89) | Docs guard: a ready feature or one-way-door pull request needs Proof's "Fresh review" line |

## Railway and Supabase

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Deploy crashed: Resend "Missing API key" | The email client was created at start-up and threw without a key | Email client created lazily; sending without a key returns an error instead of crashing (D17, PR #7) | Smoke test runs without a Resend key |
| Railway built on Node 26 | No engines pin | `engines.node: 22.x` and `.nvmrc` (D17) | — |
| "Application failed to respond" | Railway's generated domain needs the port the app listens on | `PORT=3000` in Railway and port 3000 on the domain | TRD deploy checklist |
| Database unreachable from Railway | Supabase's direct connection is IPv6-only; Railway egress is IPv4 | Use the **session pooler** connection string (TRD checklist) | — |
| "Max client connections reached" under light load | Starter pool size 90 against a small pooler limit | Pools of 5 (app) and 2 (pg-boss), env-tunable (D19, PR #9) | Smoke test burst |
| A new DB pool and auth instance per request | The build-time `preset` in runtimeConfig was empty, so `preset == 'node-server'` was false at run time | `isNodeServer()` treats anything not starting with `cloudflare` as a node server (D20, PR #10) | Unit test `is-node-server.test.ts` |
| Env var changes in Railway "did nothing" | Nuxt fixes `runtimeConfig` at build time; only `NUXT_`-prefixed names override at run time | Use `NUXT_<KEY>` names, or read `process.env` for values needed at start-up (D18) | — |

## Better-Auth 1.7 (the upgrade from the starter's 1.4)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Sign-in 500: "Drizzle schema mismatch … jwks.alg, jwks.crv" | 1.7's jwt plugin added columns | Migration 0007 (D18, PR #8) | Smoke test (sign-in) |
| **Staging down:** every `/api/auth` call 500, browser retrying `get-session` dozens of times a second, then 502s | 1.7 counts rate limits in `secondaryStorage` when one is set, and that needs an atomic `increment()` the starter's cache client lacks: "Secondary-storage rate limiting requires SecondaryStorage.increment" | `rateLimit: { storage: 'memory' }`; client IP from `x-real-ip` (D21, PR #11) | Smoke test: session checks and a 100-request burst |
| Signed in, but landed on the starter page; "Sign In" did nothing | The starter sends users to their organisation's dashboard; the bootstrap admin had no organisation, so `/` and `/signin` bounced | Bootstrap ensures organisation `senchi` and makes each super-admin its owner, on every start (D22, PR #12) | Smoke test: `/` redirects to `/senchi` |
| Every redeploy signed everyone out | With `secondaryStorage` set, sessions are kept only there, and the cache is in-memory without Redis | `session.storeSessionInDatabase: true` (D22) | Smoke test: still signed in after a restart |
| Sign-in 500 once sessions were stored: missing `session.impersonatedBy` | The admin plugin's column was never needed while sessions lived only in memory | Migration 0008 (D22) | Smoke test |
| System → Users and Roles pages: 403 | The admin plugin trusts only role `admin`; ours is `sys-admin` (D17). Listing `sys-admin` in `adminRoles` alone crashes: the role must also be defined in `roles` | `admin({ ac: defaultAc, roles: { 'sys-admin': adminAc, admin: adminAc, user: userAc }, adminRoles: ['sys-admin', 'admin'] })` (D22) | Smoke test: admin API 200 |
| Someone removed from an organisation could still read its member list (names and emails) and its record through `/api/org/members` and `/api/org/current` (#265, found writing the #74 checks) | The session keeps `activeOrganizationId` after the membership is gone, and `getActiveOrgId()` trusted it | `getActiveOrgId()` checks membership every time and answers 403 | `scripts/api-cross-tenant.mjs` in the smoke test |
| Invitation routes logged `[unhandled] APIError: No active organization` when someone with no active organisation called them (#74) | `checkOrgPermission()` let Better-Auth's `hasPermission` throw instead of answering no. A refused switch to another organisation also leaves none active | `checkOrgPermission()` turns any throw into a 403 | The smoke test's unhandled-error check, after `scripts/api-cross-tenant.mjs` |
| Every correct two-step code was refused: "Invalid two factor cookie". Password reset links most likely failed the same way (#269, found building #48) | With `secondaryStorage` set, Better-Auth keeps one-time values only there and uses them up with `getAndDelete()`; our cache client has none | `verification.storeInDatabase: true` (D61) | `scripts/two-factor-check.mjs` in the smoke test (codes, backup codes, trusted device) |
| Rule of thumb | Setting `secondaryStorage` changes where Better-Auth keeps sessions, rate limits *and* one-time values | When touching auth options, check `node_modules/better-auth/dist/db/internal-adapter.mjs` and the rate-limiter for what reads `secondaryStorage` | — |

## Payments

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Paystack shows no webhook signing secret | Paystack only offers the new `whsec_` secret once it appears in the dashboard | With no signing secret configured, the legacy `X-Paystack-Signature` (keyed with the secret key) is used even if both headers arrive (PR #6) | Unit tests in `paystack-webhook.test.ts` |
| `/api/payments/initialize` and `/verify` were open to anyone, with any amount | Starter test endpoints, no auth | Admin only until slice 3's booking checkout computes amounts on the server (D23) | Smoke test: signed-out calls get 401 |
| Paystack refusals showed as "Server Error" | `$fetch` errors were not translated | `paystackError()` returns a 502 with Paystack's own message (D23) | Unit test `paystack-error.test.ts` |
| Stored webhook payloads would have held guest emails and phone numbers | The whole event `data` was saved for idempotency | Only reference, amount, currency and status are stored (D23) | — |
| System → Payments: cards 4 and 5 unreachable, page wouldn't scroll | The System panel sets its body to `overflow-hidden` and leaves scrolling to each page; the starter's pages fit or scrolled their own tables | The page wraps itself in `h-full overflow-y-auto`. Any new page under `/[tenant_slug]/system/` must do the same | Checked in headless Chrome (Playwright, `/usr/bin/google-chrome` in the sandbox) |
| Refund: "Invalid character in transaction reference" | The reference box held the example text `TEST-…-1`; Paystack rejects the `…` | The box fills in from the latest payment; each `charge.success` row has its own Refund button; the page and the server reject references that aren't letters, digits, `- . = _` | — |
| The daily check with Paystack failed on every day that had transactions (#312, found by `scripts/reconcile-check.mjs` before merge) | Drizzle's `sql` template turns a JavaScript array into a list of parameters, so `reference = any(${refs}::text[])` became `any(($1, $2)::text[])` | Build `in (...)` with `sql.join()` (and `false` for an empty list), as `lockSlots()` does; never pass an array straight into `sql` | `scripts/reconcile-check.mjs` |
| A late payment whose places had gone was neither confirmed nor refunded, and the booking sat in `awaiting_payment` until the sweep expired it, keeping the money (#37, found by `scripts/payment-check.mjs` before merge) | The refund rule asked whether the booking had *ended*, and the sweep hadn't reached it yet | Settling a late payment that can't get its places moves the booking to `expired` in the same transaction, then refunds | `scripts/payment-check.mjs` (late payment, places gone) |
| A smoke check of a slot's held count failed on one run in four (#35) | It read "the slot" of a test product with `rows[0]`, but the start-up slot job had added 119 more days by then | Checks name the trip's date (`on_date`). Any check on slots must pick the slot by date and time | `scripts/booking-check.mjs` |
| System → Audit Log (and any long System page) couldn't scroll; fixed page by page twice before | `system.vue` set the panel body to `overflow-hidden` and left scrolling to each page | The panel scrolls (`overflow-y-auto`); the per-page wrappers were removed (#78) | `scripts/ui-sweep.mjs` checks every dashboard page at laptop and phone sizes |
| The smoke test's partner check failed on #361 at 16:20 GMT: "the partner has until …T10:00 (D8 window)" (#363) | The check allowed 15 hours; a stop asked after 16:00 GMT is due at 10:00 next morning, up to 18 hours away, so it failed on runs paid between 16:00 and 19:00 GMT | The bound is 18 hours | `scripts/partner-check.mjs` itself; a time-of-day check should cover the longest case the rule allows |

## Git on Josh's machine

| Symptom | Cause | Fix |
|---|---|---|
| `git pull` in Ubuntu: "Could not resolve host: github.com" | WSL has no network on this machine ("networkingMode None") | Use Sourcetree or PowerShell for git; never WSL |
| `git checkout master` in WSL lists every file as `M` | WSL reads the Windows checkout's file modes and line endings differently; nothing changed | Ignore it, and never commit from WSL |
| Sourcetree Pull: "Your local changes … would be overwritten by merge: docs/paystack-test-guide.md" | A file edited by hand locally that a merged pull request also changed | **Stash**, then **Pull**. Changes to docs go through pull requests, not local edits |

## Checking UI changes

Run `scripts/ui-sweep.mjs` (all dashboard pages, laptop and phone sizes). For a single page, build, start the production server locally, and drive the page with Playwright and the sandbox's Chrome (`executablePath: '/usr/bin/google-chrome'`; Playwright is installed globally). Scroll with the mouse wheel and click as a person would, and take a screenshot. Requests and curl alone missed the scroll bug.

## Security (D27)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| **Critical:** signed-out requests to `/api/admin/list/session` (and `account`, `jwks`, `user`…) returned rows: sign-in tokens, password hashes, signing keys | The starter's generic admin routes had no auth check at all, and used the database owner's connection, which bypasses RLS. Every test signed in first, so none noticed | `requireAdminTable()`: sys-admin and an allow-list that never includes secrets | Smoke test: signed-out 401 on each table, sys-admin 404 on secrets |
| A sys-admin opened `/senchi/system/payments`; a tenant owner received the System page's HTML before the browser redirected | System guards ran only in the browser (`onMounted`), and the payments page had none | `server/middleware/1.org-context.ts` refuses System pages (404) to non-admins, and redirects sys-admins to `/82brands/system` | Smoke test: a plain user gets 404 with no console markup |
| Settings showed one organisation while the API acted on another | Org-scoped APIs used the session's active organisation, which didn't follow the URL | The active organisation follows the URL (server middleware plus route middleware) | Local check: `/api/org/current` matches the page |
| Lesson | Testing only the happy path, signed in, hides missing checks | Every new route gets a signed-out and a wrong-role check in the smoke test (`code/16-security-baseline.md`) | — |

## Database migrations

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Migration 0011 would have failed on Supabase: a composite foreign key referred to a unique constraint that didn't exist yet | `drizzle-kit generate` emitted the `partnership (id, host, partner)` unique constraint after the product foreign key that needs it | Moved the constraint up by hand | Running all migrations on an empty database before opening the pull request; the smoke test does the same |
| A check that "a tenant cannot update a product" passed for the wrong reason, then failed | Under RLS with no update policy, Postgres doesn't raise an error; the update matches zero rows | The cross-tenant script checks rows changed is 0, not that an error was raised | `scripts/rls-cross-tenant.mjs` |

## Rate limits

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The partner check failed in CI after 16:00 Accra (#364) | It allowed the partner's deadline at most 15 hours after payment, but D8 gives 10:00 the next morning when the 4 hours would end after 20:00, up to 18 hours later | The check expects D8's deadline for the moment it paid, each case of the rule | `scripts/partner-check.mjs` passes at 16:24 UTC; the old bound failed then (smoke on #356). A check that depends on the clock names the rule's cases, not a margin |
| The catalogue page check redirected a signed-in admin to /signin in CI only | It ran just after the smoke test's burst of 100 session checks from the same IP; Better-Auth's rate limit (10 s window) refused the page's own session check, and the page middleware treats any failure as signed out | The smoke test waited out the window before page checks until #126 (D94) took the limit off the session check; the wait is gone | Smoke test on #125 |
| A rate-limited session check still sent a signed-in person to /signin (#126) | `fetchSession()` cleared the session on any failed `get-session`, so a 429 looked the same as signed out; staff behind one office address share Better-Auth's per-address limit, and its memory counter only resets after 10 quiet seconds, so steady use reaches any cap | A failed check keeps what was known and sets `sessionError`; the middleware retries once, then shows Try again (429/503). `/get-session` and `/organization/list` aren't limited (D94). Rate limits only run with `NODE_ENV=production`: check them against `NODE_ENV=production node .output/server/index.mjs` | `scripts/session-limit-check.mjs` (smoke step "Session check under a rate limit (#126)"); red first: on develop 300 of 400 checks got 429 and the page went to /signin |

## GitHub (D29)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Merged pull requests left their issues open (#20, #22, #76–79) | "Closes #n" only acts on merges into the default branch, which was `master`; features merge into `develop` | Default branch set to `develop` | — |
| The Site chat could not tag `v0.1.0`, publish the release, merge `master` into `develop` or change settings | The chat's GitHub access refuses tags, releases, merges and settings (HTTP 403) | Those steps are GitHub Actions (`release.yml`, `branch-cleanup.yml`) or Josh's one-time settings | — |
| Every check on every pull request failed in 3 seconds with no steps, and nothing merged went live (6 Dec, Josh) | GitHub Actions minutes for the private repository (2,000 a month) were used up in six days, mostly by the smoke test running on every push and again on merge; GitHub stops starting jobs, the migration on merge doesn't run, and Railway's Wait for CI holds deploys | D68 (fewer smoke runs, drafts first), D73 (public until 1 January, then private) | `docs/code/18-git-flow.md`, "GitHub Actions minutes"; usage check on the 15th; a scheduled reminder on 1 January |

## Josh's machine (Windows)

- The test guide's commands were bash `curl` with multi-line JSON in single quotes. That doesn't paste into PowerShell, and WSL there reports "falling back to networkingMode None", so it has no network. Prefer browser-based admin tools (System → Payments) or PowerShell-native commands in instructions for Josh.
- Sourcetree shows `master` behind `origin/master` after each merge on GitHub until you **Pull**. Merged branches stay listed until deleted.

## How to reproduce a production problem locally

1. Start a Postgres 17 (the sandbox uses `embedded-postgres`; locally, Docker `postgres:17` works). Create the roles the migrations expect: `anon`, `authenticated`, `service_role`.
2. Make a test env file with the same variable names as Railway but local values (never copy real secrets): `NUXT_DATABASE_URL`, `NUXT_BETTER_AUTH_SECRET`, `NUXT_APP_URL=http://localhost:3000`, `NUXT_SUPER_ADMIN_EMAILS`, `NUXT_SUPER_ADMIN_INITIAL_PASSWORD`, `NUXT_PAYSTACK_SECRET_KEY=sk_test_dummy`, `PORT=3000`.
3. `npm run db:migrate`, then `npm run build`, then `NODE_ENV=production node .output/server/index.mjs`.
4. Drive it with `curl`, keeping cookies (`-c`/`-b`): sign in at `/api/auth/sign-in/email` with an `origin` header, then request the pages. Watch the server output for `[unhandled]`.
5. If the build can't download fonts (no internet), temporarily disable the `@nuxt/fonts` providers in `nuxt.config.ts`, and **never commit that change**.
6. The smoke test in `.github/workflows/smoke.yml` is the same procedure as a script; copy from it.

## The planner (#111)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The free-time sheet offered dinner for a 16:00 gap (#160) | It checked only the gap's length, not the hour | Each option is tried in `layoutDay` first and kept only without a clash | Unit test; found while writing the test plan from the code's real outputs |
| An emptied day still showed "The end of your day 08:45" (#161) | `layoutDay` always added an end row | No rows for no stops | Unit test |
| A 14:00 cruise brought the group home at 22:30 with no word (#162) | No rule for the end of the day | A note on the end row when home in Accra is after 21:00 | Unit test |
| Stays laid out as lunch at 12:00, a day pass as a meal, venue transport as nothing (#164) | Unpublished stops had no kind, so the planner guessed from the name, and "nights with breakfast" matched "breakfast" first | The theme API gives every stop's kind, drafts included; the guess is a fallback, checked in a safer order | Unit test of every occasion's day |
| Romantic weekend: the cruise ran 20:00 to 01:00, after dinner (#165) | The layout followed the stops' stored order (night, dinner, cruise) | Dinner closes the day unless the guest moved it | Same |
| Funeral weekend: transport to the venue would become a 07:00 Accra pick-up (#166) | Any transfer was treated as one from Accra | Only a transfer from Accra shapes the day; other transport sits with the stops | Same |
| A saved plan never priced again once a stop the guest added was unpublished (#168) | The quote engine refuses the whole request for a stop that isn't the occasion's own or published | The refusal names the stops (`data.unavailable`); the planner takes them out, says so, and prices the rest | Smoke test (the 400 names the stop); browser check |
| "Move lunch to three pm" was ignored (#169) | Times were read only as digits; some phones' speech-to-text writes hours as words | One to twelve in words read as an hour with am/pm, o'clock, or after at/to | Unit test |
| The When calendar didn't open on a laptop (#171) | Desktop Chrome opens a date input's picker only from its own icon, and ours is transparent over the field | `showPicker()` on click | Browser check |
| The romantic weekend was priced as one night (#173) | No occasion said how many nights, so the quote used its default of one | `"nights"` in the occasion's seed, a Nights stepper, and the quote asked for them | Smoke test |
| A cruise laid out at 14:30 though its last start is 14:00 | With no start time left, the layout used its own time | The stop says "The last start that day is 14:00; the stops before run past it" | Same |
| Offline, changing the group showed the old total as if for the new group, the bar said "Pricing your day…" forever after an offline reload, and nothing re-priced when the signal came back (#255) | `requote()` kept the last quote when a request failed and had no state for a failed quote; nothing listened for `online` | Clear the quote on failure, an offline state and note, re-quote on `online` | `scripts/offline-check.mjs` in the smoke test (the #31 exit test), which fails on the old code at three points |

The smoke test can't see client-side layout, so planner rules are covered by unit tests and by the test plan Josh runs (one per pull request with something to try). Writing that plan from the code's own outputs for every occasion, rather than by hand for one, is what found these.

## The catalogue

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A publish or price change took up to 10 minutes to show, even on a fresh page load (#177) | Lists, sitemaps and occasion pages are cached for speed (10 and 5 minutes) | Every back office write clears those caches (`clearPublicCaches`); only direct database edits still wait | Local check: unpublish, then the list at once |
| A weekends-only stay showed as free from Saturday to Monday on the Stays door (#205) | `GET /api/stays` checked availability on the arrival date only | Every night of the stay is checked; the worst night wins | Smoke test (the test chalet is free Saturday for 1 night, not for 2) |
| The studio (sleeps one) said "Full on Sat 12 Dec. Try other dates." to a couple on the Stays door (#210) | Too small and fully booked were one state: the quote engine needs two of a one-unit stay, so it's full on every date | `GET /api/stays` says `tooSmall` when all a stay's rooms together sleep fewer than the group, and the card says "Sleeps one, so it can't take 2 of you." | Smoke test (the studio for 2 is too small, F2 isn't); found writing test plan R from the code's outputs |
| The same schedule rule could be added twice (#178) | No check on existing rules | One rule per weekday for overlapping dates, refused with the reason in the form and by the API | Unit test; smoke test (a repeat gets 409) |

## Guest pages

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A guest component named `ProductQuestions` skipped the Nuxt UI checks (#393) | `guest-weight.test.ts` knew back-office components by name prefix | Also fail when a skipped component is used by a guest file | `guest-weight.test.ts` "skips no component a guest file uses" |
| A local Lighthouse run passed without testing the changed product pages (#386) | `lighthouserc.cjs` adds a stay and an experience only through `LHCI_EXTRA`, which only the smoke test sets | Name them locally (`docs/code/30-quality-gates.md`) | Smoke test (sets `LHCI_EXTRA`) |
| Near you's first card touched the screen edge on phones and laptops (#180) | `snap-start` aligns cards to the scroll area's edge, ignoring its padding | Scroll padding equal to the side padding (`scroll-px-4`) | Browser check of the card's left edge against its heading |
| The planner's timeline dots sat about 1 px right of the sky bar in the app and 6 px right on the canvas boards (#224) | The dots were placed with a fixed left offset, guessed separately from the bar's position and width | One pair of variables (`--sky-x`, `--sky-w`) places both; each dot is centred with `translateX(-50%)` | Browser check measuring each dot's centre against the bar's (0 px at phone and laptop); the smoke test can't see layout |
| Near you showed the browser's grey horizontal scrollbar, and only about three cards across on a laptop (#225) | A plain overflow row with fixed 16 rem cards | `CardRail`: no browser scrollbar, four across from 1024 px, swipe with snap on phones, arrows on mouse devices and dots | Browser check of card widths, scrollbar height (0) and arrows at phone and laptop |
| "Tell me in your own words" sent guests from an occasion page back home (#183) | The box lived inside the home page | One `TellMe` component, opened in place wherever it's used | Smoke test (no `/#tell-me` link on occasion pages) |
| A stay's page said "Here's your trip: f3, a flat for two" (#232) | The planner lowercased the first letter of every name to read mid-sentence, which breaks unit codes | `midSentence()` lowercases only a plain first word ("Island cruise"), never one with a digit or more capitals | Unit test (`tests/unit/catalogue/midSentence.test.ts`); found walking the new stay page before the test plan |
| The first build with `@vite-pwa/nuxt` failed: "Cannot add property path, object is not extensible" (#33) | The module loads `pwa.config.ts` from the project root by itself, and ours exported named options | The options live in `pwa-options.ts` | The build in CI; the file name is noted at the top of `pwa-options.ts` |
| `selfDestroying: true` built a normal service worker with no warning (#33) | `@vite-pwa/nuxt` v2 dropped the option | Our own kill switch: `pwa.disable` plus `server/sw-self-destroy.ts` at `/sw.js` | Browser check in a persistent profile (one registration before, none after); the smoke test checks the normal `/sw.js` |
| Lighthouse scored the home page 56 on a phone; every guest page lacked `<html lang>` (#115) | The server compressed nothing (Nitro doesn't by default, and CI measures the server directly), 46 small scripts loaded on the first page, and i18n's locale never reached `<html>` | Precompressed build files, a page-compression Nitro plugin, chunks under 20 KB merged, `lang` set in `app/app.vue` | The Lighthouse and axe gates and a compression check in the smoke test (`docs/code/30-quality-gates.md`) |
| Guest pages scored 84–90 with compression on; first paint stayed at 2.6 s (#239) | Lighthouse's phone model counts every high-priority request before first paint, and Nuxt preloaded about 20 scripts; each extra language also tripled the routes built at start-up | No preload hints on guest pages, auth client and i18n compiler out of the guest bundle, English only, smaller CSS | The Lighthouse gate at 90 (median of three runs) in the smoke test |
| A heart on the Near you row did nothing when tapped straight after scrolling to it (#239, caught by the saved-lists walk) | `hydrate-on-visible` doesn't replay a tap made before hydration | The rail hydrates normally; only forms use `hydrate-on-interaction`, which replays the tap | `docs/code/30-quality-gates.md` lists the pitfall |
| Guest pages scored 90–96 in this sandbox but 86–89 in CI (#239) | The sandbox built without web fonts (Google Fonts unreachable), so it never downloaded them; CI did, and the font files sat on the first paint's path | Fonts now come from @fontsource npm packages (the `npm` provider), so every build has them with no network: upright faces, Latin subsets only. A stale `null` in `node_modules/.cache/nuxt/fonts` after a failed resolve makes the next build fail the same way; delete that folder | Local measurements now match CI; the Lighthouse gate |
| #242 failed the performance bar on three guest pages although it changed no guest code (#243) | The pages sat at 88–91 in CI, so ordinary run-to-run variation decided the result; the first script carried Nuxt UI's shell (138 KB compressed) and every page loaded the back office's 190 KB stylesheet. The Stays door also shifted 0.12 when its cards arrived, hidden in CI by timing | Guest pages render without `<UApp>` and Nuxt UI's CSS (`BackofficeShell`, `backoffice.css`), their own toast, and placeholders on the Stays door: 93–97 locally, no shift | Smoke test (guest pages don't link the back-office stylesheet; sign-in does); unit test `guest-weight.test.ts`; Lighthouse on every pull request |
| #242 failed again on `/business-trip` (89) with no guest change (#248) | GitHub's runners differ in speed: the same build scored 95–98 on a runner with a machine benchmark of about 3,400 and 89–96 on one of about 2,200. Pages had headroom only on the fast ones. The log now prints each page's numbers and the runner's benchmark (`scripts/lhci-summary.mjs`) | Inline only the font faces English text needs (78 rules to 26), and draw occasion and product pages' reading sections without hydrating them | The smoke test counts inlined font faces (at most 30, no Cyrillic) and checks the reading sections are server-rendered; Lighthouse on every pull request |
| #250 and #251 failed the performance bar on four guest pages (87–89) (#252) | Two things before the first paint: the main stylesheet was its own request, and Chrome's preload scanner fetched every `<link rel="stylesheet" disabled>` marker Nuxt leaves for component styles it has inlined (the `disabled` attribute doesn't stop the scanner; `media="not all"` does) | `server/plugins/guest-styles.ts` puts linked stylesheets in the page and adds `media="not all"` to the markers | Smoke test (no fetchable stylesheet on guest pages) |
| On the Stays door, **Pick a date** only revealed a date field: the guest had to tap again (on a laptop, the small calendar icon) to see a calendar. The stay page's booking box had the same field (#257, found by Josh) | A date field opens its calendar only from the icon on laptops, and a field that has just appeared needs its own tap. The planner had fixed this for itself (#171) but not in a shared helper | `openDatePicker()` (`layers/catalogue/app/utils/datePicker.ts`) calls `showPicker()` from the tap, falling back to focus. The Stays door calls it on the same tap that reveals the field, and every guest date field calls it on click | `scripts/flow-check.mjs` in the smoke test |
| On a laptop, **Pick a date** opened the calendar in the window's top-left corner, away from the field; phones were fine (#292, found by Josh) | #257 called `showPicker()` straight after Vue added the field. Chrome places its calendar from where the field was last painted, and a field added in the same frame hasn't been painted yet. Phones show a full-screen calendar, so position never showed there. Not a missing box: the field already had its size when called | `openDatePickerWhenShown()` waits two frames before `showPicker()`; the tap still counts | `scripts/flow-check.mjs` marks date fields once a frame has drawn them and fails if a calendar opens on one that hasn't been drawn (checked: fails on the old code) |
| With `@nuxtjs/i18n` replaced by `@intlify/unplugin-vue-i18n` (D58), every back-office page returned 500: `Cannot find module '.output/server/vue-i18n/dist/vue-i18n.runtime.mjs'` | The plugin points `vue-i18n` at its runtime-only file. The server build left that as an import from `node_modules`, written as a path relative to `.output/server`, and Nitro didn't copy the file | `build.transpile: ['vue-i18n', '@intlify/core-base', '@intlify/shared']` bundles it into the server build | Smoke test (every back-office page, `/signin` text rendered on the server) |
| On slow 3G, tapping a tab or Pay on the trip hub in the first four seconds did nothing (#52) | The page's heading shows in under a second, but its script takes about 4.6 s to arrive and wake the buttons; a tap before that is lost | Tabs are links (`#panel-…`) that show their panel by themselves (`:target`) until the script takes over; Pay, Plan it with your group and Add to my calendar are disabled until it arrives | `scripts/offline-check.mjs` on slow 3G (in the smoke test) |
| A request's booking page wasn't there with no signal (#52) | The Book sheet moved to it inside the app, so the app's worker never saw a page load to keep | The Book sheet opens the trip hub with a full page load (`window.location.assign`) | `scripts/offline-check.mjs` (the hub opens with no signal) |
| The postcard didn't grow into its page: Chrome changed page with no transition, though `app.viewTransition: true` was set (#113, found before merging) | In Nuxt 4.7, `app.viewTransition` only says what the transition does; the client plugin that starts it is added only when `experimental.viewTransition` is on | `experimental.viewTransition` is set in `nuxt.config.ts`; `shell-switch.global.ts` turns transitions on between guest pages | `scripts/flow-check.mjs` checks that tapping a postcard starts one transition and that it ran |
| A first visit to any guest page set a year-long `senchi_prefs` cookie before the guest chose anything, against D59 (#113, found by the fresh review) | `useCookie` with a `default` writes the default back on the server | Read the cookie once with `readonly`, write it only when a switch is flipped | `scripts/flow-check.mjs`: a first visit sets no Data and motion cookie |
| A clip put under `public/media/` after the build answered with a redirect to the sign-in page, not the file (#113, found before merging) | Nitro serves only the public files that were there at build time; any other path goes to the app | Media files go in `public/media/<photoSet>/` in the same pull request as the seed that names them (`docs/code/37-motion-and-media.md`) | `cleanThemeMedia` only accepts `/media/` paths or https links; the docs say where the files go |
| The trip hub's tab words sat at the top of their pill on phones (#382, found in #358's screenshots) | The tabs became links in #52 so an early tap works; a button centres its content and a link doesn't, so `min-height` left the words at the top | `.tab` centres its content with flex | `scripts/flow-check.mjs` measures each tab's words against its pill (red first: off by 12 px) |

## The back office

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The bookings list showed GH₵0 paid on a booking whose deposit had been paid; the booking's own page was right (#45, found before opening the pull request) | The paid sum was a subquery written in Drizzle's `sql` with `${booking.id}`. Drizzle prints that as a bare `"id"`, so inside `from payment p` it meant the payment's own id and matched nothing | Spell the outer column out: `"booking"."id"` | `scripts/back-office-check.mjs` (the list shows paid against the total; it failed on the old code) |

## The Test Lab and the in-app manual

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The guest booking plan's CSV couldn't be loaded into System → Test Lab: "test number \"0\" should start with its section, like 01" (#350) | The parser wanted a section letter or 0 followed by 1–3 digits, but the plans number section 0's set-up test as just 0, and no check read the CSVs in `docs/test-plans/` | Section 0's test may be numbered 0 | Unit test: every CSV in `docs/test-plans/` loads (`tests/unit/testlab/plan-csv.test.ts`) |
| What's new rendered an empty panel; the page still answered 200 and showed its title (#333, found before merging) | A component in `components/manual/WhatsNewView.vue` is registered as `ManualWhatsNewView` (Nuxt adds the folder name unless the file name starts with it), so `<WhatsNewView>` stayed an unknown tag | The pages use `<ManualWhatsNewView />` | Smoke test looks for the notes' text in the page and for no leftover `<ManualWhatsNewView` / `<ManualView` tag, not just a 200 |
