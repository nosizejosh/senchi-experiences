# 31 Public API v1: occasions, experiences, partners, availability, and agent bookings (#118, #119, D55, D85)

An API under `/api/v1` that AI agents, partners' sites and anyone else can use without a key, described by an OpenAPI 3.1 document at `/api/v1/openapi.json` (linked from `/llms.txt`). It carries what the guest pages already show and nothing more: published records, guest prices from the pricing engine, the policy wording. No net rates, markups, drafts, placeholder partners, contacts or guest data. Reads are GET only. The one way in is the agent path (#119, D85): a quote, a booking that holds for 15 minutes, and the page where the person agrees to the terms and pays.

## Endpoints

| Path | Answers | Cache |
| --- | --- | --- |
| `GET /api/v1/openapi.json` | The OpenAPI 3.1 document, with absolute URLs for this site | 1 hour |
| `GET /api/v1/themes` | Every occasion that isn't hidden: slug, name, `status` (`bookable` or `coming_soon`), tagline, summary, page | 5 min |
| `GET /api/v1/themes/{slug}` | One occasion: intro, group size, policy (`depositPercent` and the payment, cancellation, exception and weather wording), its suggested stops (`published: false` for a stop whose product is a draft, shown by label only), FAQs, `planUrl` | 5 min |
| `GET /api/v1/experiences[?kind=]` | Published products, optionally one kind (`experience`, `meal`, `day_pass`, `stay_night`, `transfer`, `add_on`; anything else is 400) | 5 min |
| `GET /api/v1/experiences/{slug}` | One published product with its schedule (rules still in force, closed dates in the next 90 days, places only when the partner shows them) and `trust` (the month it was tried, licence and insurance validity) | 5 min |
| `GET /api/v1/partners` | Partners with at least one published product: slug, name, type, page | 5 min |
| `GET /api/v1/partners/{slug}` | One partner and its published products | 5 min |
| `GET /api/v1/availability?product=&date=[&days=&guests=&nights=]` | For one published product, day by day for 1 to 14 days from `date`: `open`, `on_request`, `closed`, `full` or `too_short` (a stay needing more nights from that day, with `minNights`), start times, and the group's price | never (`no-store`) |
| `POST /api/v1/quotes` | A day priced like the planner: lines with their own terms, totals, deposit, balance date, the policy, `needsQuote` (the host prices it) | never |
| `POST /api/v1/bookings` (header `Idempotency-Key`) | Books for a person: the quote request plus `contact` and `agent: { name }`. 201 with the booking, `paymentUrl` (the booking page with its own token, given only here, for the person), and `statusUrl` and `token` (a status-only token for the agent); 200 for a retry with the same key from the same agent; 409 for a changed request, a closed or full day; 403 until booking opens (a signed-in sys-admin may) | never |
| `GET /api/v1/bookings/{code}?token=` | That booking with the status token: status, amounts paid, stops with their own terms, the policy, `termsAccepted`, `holdExpiresAt`; `paymentUrl` null. Wrong code or token, or the page's token: 404 | never |

Unknown slugs and drafts are 404. Bad parameters are 400 with a sentence saying what to send. Any other method than the one a path takes (and the CORS preflight OPTIONS) is 405.

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/apiV1.ts` | Every response shape, as mappers that copy named fields only (`v1ThemeSummary`, `v1ThemeDetail`, `v1Experience`, `v1ExperienceDetail`, `v1Partner`, `v1AvailabilityDay`), `V1_PATHS`, and `openApiSpec(origin)`. A column added to a table never reaches the API until it's added here and to the spec |
| `layers/catalogue/server/middleware/api-v1.ts` | For paths under `/api/v1` only: CORS (`Access-Control-Allow-Origin: *`, no credentials, `Idempotency-Key` allowed), `X-API-Version`, OPTIONS → 204, any method but POST on `/quotes` and `/bookings` and GET elsewhere → 405, and 120 requests a minute per address (`allowRequest('api-v1:<ip>', …)`, its own window, so the site isn't affected) → 429 with `Retry-After: 60` |
| `layers/catalogue/server/api/v1/themes/*`, `partners/*`, `experiences/index.get.ts` | Lists read `loadGeoRecords()` (the same published records as the sitemap and llms.txt, cached 10 minutes) |
| `layers/catalogue/server/api/v1/themes/[slug].get.ts`, `experiences/[slug].get.ts` | Call the site's own public endpoints (`/api/themes/:slug`, `/api/experiences/:slug`) in-process without cookies, so a sys-admin preview can never come through, and map the result. A response flagged `draft` is 404 as a second guard |
| `layers/catalogue/server/api/v1/availability.get.ts` | Loads the oldest published product with the slug (the one the pages show), its schedule rules and exceptions over the range, and runs `quoteDay()` once per day with that product as the only stop. Same date rules as the quote engine: Ghana time (UTC), from today to 18 months ahead |
| `layers/booking/server/api/v1/quotes.post.ts`, `bookings/index.post.ts`, `bookings/[code].get.ts` | The agent path (#119, D85): `planDay()` and `submitBooking(…, { via: 'agent', agent })`, mapped by `v1Quote()` and `v1Booking()`. `agentKey()` turns the header into the booking's uuid key under an agent-only namespace. `v1Booking(view, { page?, status }, origin, { priceChanged? })`. The person's consent is taken by `POST /api/bookings/:code/pay` (`acceptTerms`, once, from this site's page only) |
| `tests/unit/catalogue/api-v1.test.ts` | Mappers drop private fields even when the input carries them; every `V1_PATHS` entry has a route file; every `$ref` in the spec resolves; each operation documents 429 |

## Rules for changing it

- **Additive only within v1.** New optional fields and new endpoints are fine (bump `API_V1_VERSION`'s minor version and add them to the spec). Renaming or removing a field, or changing what a value means, is a v2 under `/api/v2` with v1 kept running.
- **Prices come from the engine.** `guestPricePesewas` is the stored guest price (D35) and `amountPesewas` the quote engine's (D39). Never accept an amount from a query.
- **Nothing private.** Before adding a field, ask whether a guest page already shows it. Add the field name to the private list in the unit test if it's one that must never appear.
- **The smoke test** checks the spec, a draft staying hidden, the private fields, errors, CORS, 405 and the rate limit (`.github/workflows/smoke.yml`, "public API v1").

## Measuring assistants (#122, D113)

- `layers/catalogue/shared/utils/aiTraffic.ts`: `aiAssistant()` (a tag or host to an assistant's tag), `aiReferral()` (utm_source first, else `document.referrer`), `aiCaller()` (user agent; training crawlers are `crawler`), `aiBookings()` (by month: `created_via` agent, or a known assistant as source; expired holds left out; shown by assistant or cleaned source, never the agent's free-text name), `lastMonths()`, `monthOf()`.
- `countAi(kind, client)` (`layers/catalogue/server/utils/countAi.ts`) never throws. A visit upserts `ai_traffic` (month, kind, client) +1 at once. An `api` (or `mcp`) call is only added to the process's tally (`aiTally()`, D153, #414); `flushAiCounts()` writes it as one upsert that adds each number, every minute (`layers/catalogue/server/plugins/aiCounts.ts`), on shutdown, and first thing in `GET /api/admin/ai-traffic`. A failed write keeps its counts for the next one; a crash loses at most a minute. The `/api/v1` middleware calls `countAi` for every allowed call without waiting.
- `POST /api/visits/ai { assistant }`: public, one of `AI_ASSISTANTS` or 400, 10 a minute per address (more are dropped with 204), reads nothing else. The guest layout's `rememberCameFrom()` sends it with `navigator.sendBeacon` once a tab (`sessionStorage` `senchi:ai-visit`), and `withAssistant()` makes an untagged visit's source the assistant with medium `ai`.
- `GET /api/admin/ai-traffic?months=6` (sys-admins): `{ months, names, visits, calls, bookings }`; the page is `system/ai-traffic.vue`.
- Checks: `tests/unit/catalogue/ai-traffic.test.ts`; `tests/unit/catalogue/ai-tally.test.ts` (one row per month, kind and assistant; nothing written until a flush; a failed write kept; never twice); smoke "Still signed in after a restart" (calls held in memory are written on shutdown); smoke "System → AI and agents"; `scripts/flow-check.mjs` "a guest from chatgpt.com".

## Not yet

An MCP server (#120) and agent-payment protocols (#121). The agent path's smoke check is `scripts/agent-check.mjs` ("Agent booking path through the public API (#119)").
