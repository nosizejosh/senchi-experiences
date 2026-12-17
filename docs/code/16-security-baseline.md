# 16 Security baseline

Decision D27. Every pull request keeps these true; the smoke test checks most of them against the production build. User-facing version: `manual/05-security.md`.

## Rules

1. **Every API route authorises on the server, first thing.** Use one of:
   - `requireSysAdmin(event)` (platform data);
   - `requireOrgAccess(event, slug)` or `checkOrgRole(event, roles)` (organisation data);
   - `requireAuth(event)` (the caller's own data);
   - a signature check (webhooks).

   A route with none of these must be public by design and say so in a comment (e.g. `GET /api/platform/signup`).
2. **No generic data access to secrets.** `/api/admin/list/[table]` and `/api/admin/count/[table]/[column]` serve only `ADMIN_READABLE_TABLES` (`server/utils/adminTables.ts`) to sys-admins. Never add `account`, `session`, `jwks`, `verification` or webhook payloads.
3. **Pages are not protection.** Data must be protected by the API. Restricted pages must also be refused on the server: `server/middleware/1.org-context.ts` returns 404 for `/admin/<slug>/system/**` to non-sys-admins and for `/admin/<slug>/files` to anyone but that organisation's owners and admins and sys-admins (D164), and redirects sys-admins to the platform organisation's address. New restricted areas get the same treatment. The Test Lab's `/lab` and `/lab/report/…` are refused to anyone who isn't a tester (`layers/testlab/server/middleware/2.lab-page.ts`, D64). The in-app manual is served only through `/api/manual`, filtered by who is asking; a page someone may not read is 404 (D92, `36-in-app-manual.md`).
4. **Organisation scope comes from membership, never from the request body.** The active organisation follows the URL (`1.org-context.ts`); APIs check membership of the organisation they touch.
5. **Fail closed.** If an access check can't run (network, database), refuse; `auth.global.ts` aborts with 503 rather than rendering. A session check that gets no answer (429 or an error) is neither signed in nor signed out: the page aborts with 429 or 503 and offers Try again (#126, D94). The session check and organisation list aren't rate limited; sign-in and password routes are. Every rate limit, ours and Better-Auth's, counts the address `resolveClientIp()` decides (D172): on Railway, `X-Real-IP`, or `CF-Connecting-IP` only when `X-Real-IP` is a Cloudflare address and the request carries our zone's `X-Senchi-Edge` secret; never a header from anyone else. Use `clientIp(event)` for a new limit, never a header.
6. **No debug or test endpoints in production.** (`/api/test-rls` was removed.) The Better-Auth API reference (`openAPI`) runs only when `NODE_ENV=development`, decided at run time.
7. **No personal data in logs.** The access log prints paths without query strings; audit entries hold references and amounts, never emails, phone numbers, OTPs or card details.
8. **Account existence is not disclosed** while sign-up is closed: `/api/org/check-email` answers 404.
9. **Security headers** on every response (`server/middleware/0.security-headers.ts`): HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP.
   **Content security policy on every page (D109, `server/utils/csp.ts`, `server/plugins/zz.csp.ts`).** Scripts only from our own origin plus the inline scripts Nuxt and unhead put in `<head>` and after the app, listed by sha256; the app's own markup and teleports are never hashed, so a script that reached the rendered app is refused. No `unsafe-inline` or `eval` for scripts, no inline `on…=` handlers, no frames, no plugins, `frame-ancestors 'none'`, requests only to our origin. Styles may be inline; images and clips may come from any https host (catalogue photos are links, #193). Paystack checkout is a full-page redirect, so it needs no entry. Browsers report violations to `POST /api/csp-report` (public by design, small bodies with a length only, 20 a minute per IP, one log line with the path but no query). `NUXT_CSP=report-only` or `off` on Railway changes it without a code change (the service restarts); the default is enforce. An inline `<script>` added through `useHead()` is fine (its hash is added), but `eval`, `new Function`, inline handlers and other sites' scripts are refused. Import Zod's `z` only from `layers/shared/app/utils/zod.ts`, which turns off Zod's eval probe. Analytics or error reporting will need their host in `buildCsp()` and a decision (see Cookies). Cloudflare features that inject scripts (Rocket Loader, Email Address Obfuscation, JavaScript detections, Web Analytics' automatic beacon) are blocked by the policy: keep them off, or add them by decision. Checked by `tests/unit/platform/csp.test.ts`, the smoke test's header lines and `scripts/csp-check.mjs` in a real browser.
10. **Trusted origins** for auth: the app's own URL; `localhost` only in development.
11. **Two-step sign-in before money moves (D61).** Routes that move money use `requireMoneyAdmin()` (`layers/payments/server/utils/requireSysAdmin.ts`): a sys-admin with an authenticator app turned on. The secret and backup codes live encrypted in `two_factor` (RLS on, no policy, not in `ADMIN_READABLE_TABLES`). `scripts/two-factor-check.mjs` checks it in the smoke test. Host routes that refund (a partner's no, and cancelling for a guest, D80, D84) are for the host's owners and admins as well, and need the same two-step sign-in of everyone who calls them (`scripts/partner-check.mjs`, `scripts/cancel-check.mjs`). The one exception is a partner's own no on their own stop (`POST /api/partner/:slug/lines/:id/answer`, D168): no two-step sign-in, because their silence until the deadline refunds the same; it needs the supplying partner's owner or admin, a paid booking, the deadline not passed, a reason and `confirm: true` (`scripts/partner-portal-check.mjs`).
12. **Secrets live only in Railway variables.** Never in code, chat, logs or the database where an API can read them.
13. **Dependencies (D109).** CI fails on a high or critical advisory in the production dependencies (`npm audit --omit=dev --audit-level=high`). One with no upstream fix gets an `overrides` entry in `package.json` (as `tar` has, a build tool's dependency) or a dated decision saying why it can wait. Dependabot (`.github/dependabot.yml`) opens one grouped pull request a week for minor and patch updates (majors on their own, two open at most) and one a month for Actions, into `develop`, with no automatic rebases (comment `@dependabot rebase` when one is due). Security updates come as advisories appear once Josh switches them on (GitHub → Settings → Code security → Dependabot security updates). The docs guard skips the description rules for `dependabot[bot]`'s pull requests only. Nuxt security releases are merged within a week (TRD).

## Cookies (D59)

- The site sets only essential cookies, all for signed-in staff: Better-Auth's `better-auth.session_token` and `better-auth.dont_remember`, and `dashboard-sidebar-default` (the sidebar width the user set). Guest pages set none until the guest flips a switch in Data and motion: then `senchi_prefs` remembers those choices for a year (D95; essential, a setting the guest chose). A guest's plan and saves live in IndexedDB and local storage on the phone.
- Essential cookies need no consent, so there is no cookie notice.
- Adding any analytics, advertising or other non-essential cookie or tracker needs a new decision and a consent bar first. The bar must be small, must not cover content, must have a working "No", and must load nothing until the visitor agrees.

## Checklist for a new route or page

- Which of the guards in rule 1 applies? Is it the first line?
- Does it take an organisation from the request? Check membership of *that* organisation.
- Could it return another tenant's rows? Add a check to `scripts/api-cross-tenant.mjs` and list the route file in `scripts/api-cross-tenant-routes.mjs` (or in its exempt list, with the reason). A unit test fails a route under `/api/host`, `/api/org` or `/api/partner` that is in neither.
- Does it read the active organisation from the session? Use `getActiveOrgId()` or `checkOrgRole()`, which check membership; never `session.activeOrganizationId` on its own (#265).
- Does it log anything personal?
- Is it a restricted page? Add it to the server middleware and a smoke check.
- Add the case to `.github/workflows/smoke.yml` (signed-out 401, wrong-role 403/404).

## Known gaps (GitHub Issues)

- **Moderate advisories:** `npm audit --omit=dev` shows 9 moderate ones in transitive dependencies; CI gates only at high (D109). Dependabot's weekly pull request picks them up as fixes are released.
- **Starter demo endpoints** (`/api/mails`, `/api/members`, `/api/notifications`): static fake data behind the "Sample data" pages, signed-in only (D108). Each goes when its page shows real data (#43). `/api/customers` went with the guests list (#383, D128).
- `GET /api/host/:slug/guests`: the host's members or a sys-admin (`requireHostAccess`); contact details for the host's own guests, never logged; another host's address is 403, a non-host 404 (`api-cross-tenant.mjs`).
- **Files (D164, #267):** each organisation's own store, for its owners and admins and sys-admins; members get 403 from `/api/org/files` and 404 for the page, on the server and in in-app navigation. Files are opened only through the server (`nosniff`, `private, no-store`); the store is a private bucket with no public or signed links (D165). The starter's own-upload RLS policies cover only rows with no organisation. Upload size is refused from `content-length` before the body is read.
- **RLS:** the server mostly uses the owner connection, which bypasses RLS. RLS is defence in depth. Every table with `organization_id` must have RLS on (unit test `tests/unit/schema/rls-coverage.test.ts`), and `scripts/rls-cross-tenant.mjs` reads each tenant table as members of two hosts and a partner in the smoke test (`code/20-catalogue-schema.md`). Add each new tenant table to it.

## Cross-tenant checks (#74)

Two layers, both in the smoke test, both with two organisations:

| Layer | Script | What it proves |
| --- | --- | --- |
| Database | `scripts/rls-cross-tenant.mjs` | Through RLS, members of host A, host B and partner P each see only their own rows of every tenant table (catalogue, organisation, member, invitation, host request, file, audit log), and host B's owner can't change or delete host A's organisation, members or invitations. The database refuses rows that mix organisations. |
| API | `scripts/api-cross-tenant.mjs` | Host B's owner, signed in, tries every back-office route with Senchi Retreat's ids: 403 under Senchi's address, 404 under their own, Senchi's rows unchanged. Someone removed from an organisation is refused at once. |

New tenant table: add it to the database script. New route under `/api/host`, `/api/org` or `/api/partner`: add a check to the API script and its file to `scripts/api-cross-tenant-routes.mjs`; the unit test `tests/unit/schema/api-cross-tenant-coverage.test.ts` fails until you do. Run both locally against a seeded database and the production build:

```bash
NODE_ENV=test node scripts/rls-cross-tenant.mjs
NODE_ENV=test node scripts/api-cross-tenant.mjs http://localhost:3000
```

## History

On 29 Nov 2026 the audit found:
- `/api/admin/list` and `/api/admin/count` (from the starter) answered **signed-out** requests for any table, including sessions, password hashes and signing keys;
- System pages were refused only in the browser.

Fixed in D27; see `learnings.md`.

## Public routes (no sign-in)

Only these answer without a session, and they return platform content or published catalogue data only:
- `GET /api/themes` and `GET /api/themes/:slug`;
- `GET /api/themes/:slug`: the theme's wording and look, each bundle stop's kind (stay, meal, transfer and so on, drafts included, as structural as its label, #164), and the partner name, guest price and duration only when its product is published (no rates, markups or draft details);
- `POST /api/plan/quote`: prices an occasion's day from published products, schedules and the policy in the database; the request gives only occasion, date, guests, nights and optionally the guest's own stops as slugs, each the occasion's own or published (D41); no rates, markups, contacts or guest data; rate-limited to 60 a minute per address; holds nothing (`docs/code/26-quote-engine.md`);
- `GET /api/experiences`: published products only, with name, kind, partner, guest price, duration, group limits, booking mode and meeting point (#96), and no rates or markups;
- `GET /api/experiences/:slug` and `GET /api/partners/:slug`: published records, or drafts for a sys-admin with `?preview=1`; an experience also carries its schedule (days, start times, closed dates in the next 90 days), places per departure only when the product's `show_places` is on (#179), and who runs it (#194): the month it was tried, and licence and insurance validity from the partner's dates, with no file ids or contacts;
- `GET /api/stays/suggest`: published stays that sleep the group on every night, ranked for an occasion, spend and feel, with units at one place put together; each option priced by the quote engine for its share (#207); same rate limit; no rates, markups, contacts or guest data; holds nothing;
- `GET /api/stays`: published stays priced for a date, nights and group by the quote engine, and the published experiences, meals and day passes open that first day (#196); rate-limited to 60 a minute per address; no rates, markups, contacts or guest data; holds nothing;
- `POST /api/interest`: rate-limited, consent required, nothing echoed;
- `POST /api/visits/ai`: one known assistant's name, counted by month (#122, D113); 10 a minute per address; nothing else read or kept, nothing returned;
- `POST /api/saves`: a heart on a published product adds one to that product's count for the day (D51); the body is only a product slug and saved or not; nothing about the guest is stored or logged; 60 a minute per address (beyond that it answers 204 and counts nothing); unknown or unpublished products are ignored;
- `GET /api/fx`: pounds, dollars and euros per cedi from a daily public rate (#195); no guest or tenant data; answers with no rates when the source is down;
- `GET /api/v1/…` (the public API, D55, `docs/code/31-public-api.md`): themes, published experiences, partners and availability, each response built from a named list of fields; drafts are 404 (no preview, no cookies); availability prices one published product through the quote engine from the database, with only product, date, days, guests and nights from the query; CORS open with no credentials; GET only except the agent path; 120 a minute per address; reads hold nothing;
- `POST /api/v1/quotes`, `POST /api/v1/bookings`, `GET /api/v1/bookings/{code}` (the agent path, D85): quotes priced from the database like the planner; bookings through `submitBooking()` with an `Idempotency-Key` scoped to the agent's name, the same open-booking gate as guests (a signed-in sys-admin until booking opens) and 10 a minute per address; the answer never carries the contact, payments or references; the agent gets a status-only token (`bookingStatusToken()`, which the booking page and pay route refuse) and the page link once, for the person; the person's terms are agreed only by `POST /api/bookings/:code/pay` from this site's own page (Origin checked) and recorded once the checkout opens; Every allowed `/api/v1` call adds one to a monthly count for the assistant its user agent names (#122, D113); the user agent itself is never stored or logged.
- `POST /mcp` (the MCP server, #120, D152, `docs/code/31-public-api.md`): the same reads and agent path as `/api/v1`, through the same functions, so the same fields, prices, gate and limits; one 120-a-minute budget per address with `/api/v1`; CORS open with no credentials, every Origin accepted (public and keyless), and a request with another site's Origin never treated as a signed-in sys-admin; no sessions; 64 KB bodies; GET 405; a tool that fails logs its name only, never its arguments; each tool call adds one to the month's `mcp` count for the assistant its user agent names (#413, D113), the user agent itself never stored or logged;
- `GET /robots.txt`, `/sitemap.xml`, `/llms.txt` and `/llms-full.txt`: built from the same published records as the guest pages, with no drafts, placeholder partners, net rates or guest data (`docs/code/24-geo-and-search.md`);
- `/saved` (the guest's lists, kept in their browser's localStorage, never on the server) and the guest pages (`docs/code/22-guest-pages.md`), including the planner `/plan/:theme`, which uses only `GET /api/themes/:slug` and `POST /api/plan/quote` and keeps the plan in the guest's browser (IndexedDB), never on the server (`docs/code/27-planner.md`), until the guest shares it with a group (below).
- Shared trip plans (#99, D160, D161, `docs/code/44-groups.md`): `POST /api/groups/codes` (a 6-digit SMS code to a Ghana mobile while `NUXT_GROUP_JOIN_CODE` is on; 5 an hour per address, 3 per number; the number never echoed or logged); `POST /api/groups` (shares a plan checked and priced by the quote engine; 10 an hour per address); `GET /api/groups/:code` (the plan with first names, votes, comments and suggestions, never a phone; the code is 12 random characters; `noindex`; 240 a minute per address); `POST /api/groups/:code/join` (a first name and phone, and the code while the switch is on; 20 an hour per address; 200 people a plan); `POST /api/groups/:code/act` (a member's token in `x-group-member`, kept hashed; organisers' moves 403 to members; 60 a minute per member). `scripts/group-check.mjs` in the smoke test.

- `POST` and `DELETE /api/bookings/:code/push` (reminders on this phone, #246, D149): the booking page's signed token (never the agent's status token), 10 a minute per address, `no-store`. POST also needs the site's Origin (a browser from another site is refused; a script can send any Origin, so this is not the server's protection), the push key pair set, an endpoint on a known push service over https (the server sends to it later, so no other address is taken: no server-side request forgery), a real P-256 phone key and a booked trip still to come, at most 6 live phones per booking. Both answer only `{ on }`: nothing about the booking or the guest. Smoke: wrong token 404 for both, no Origin 403, another address 400, a bad key 400, a held booking 409.
- Gift cards and codes (#62, D170, D171): `GET /api/codes/site` (the link window, whether cards are sold, the friend's offer; no personal data), `GET /api/gift/buy` (amounts on sale), `POST /api/gift` (starts a purchase; rate-limited; nothing issued until Paystack confirms), `GET /api/gift/<signed token>` (the card's page: never the buyer's contact), `POST /api/bookings/<code>/gift-card` (the booking's signed token; tries limited per address and per booking, both settings). The back office routes `/api/admin/codes/*`, `/api/admin/gift-cards/*`, `/api/admin/affiliates/*` and `/api/admin/offer-codes` are sys-admin only, and every change needs two-step sign-in (`requireMoneyAdmin`).
- Taxes (#549, D191, D192): `GET /api/admin/taxes` is sys-admin only; `PUT /api/admin/taxes` needs two-step sign-in too (`requireMoneyAdmin`). Guests get taxes only as `guestTaxes()` lines on their own quote, booking and card (labels, rates, amounts), never the settings or another booking's figures.
A new public route must be listed here, return no tenant-private or guest data, and get a smoke check.
