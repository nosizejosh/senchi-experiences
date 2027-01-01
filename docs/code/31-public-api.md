# 31 Public API v1: occasions, experiences, partners, availability, and agent bookings (#118, #119, D55, D85)

An API under `/api/v1` that AI agents, partners' sites and anyone else can use without a key, described by an OpenAPI 3.1 document at `/api/v1/openapi.json` (linked from `/llms.txt`). It carries what the guest pages already show and nothing more: published records, guest prices from the pricing engine, the policy wording. No net rates, markups, drafts, placeholder partners, contacts or guest data. Reads are GET only. The one way in is the agent path (#119, D85): a quote, a booking that holds for 15 minutes, and the page where the person agrees to the terms and pays.

## Endpoints

| Path | Answers | Cache |
| --- | --- | --- |
| `GET /api/v1/openapi.json` | The OpenAPI 3.1 document, with absolute URLs for this site | 1 hour |
| `GET /api/v1/themes` | Every occasion that isn't hidden: slug, name, `status` (`bookable` or `coming_soon`), tagline, summary, page | 5 min |
| `GET /api/v1/themes/{slug}` | One occasion: intro, group size, policy (`depositPercent` and the payment, cancellation, exception and weather wording), its suggested stops (`published: false` for a stop whose product is a draft, shown by label only), FAQs, `planUrl` | 5 min |
| `GET /api/v1/stays[?near=&within_minutes=]` | Published stays, each as on `/experiences` (1.8.0, #1270, D469). With `near`, nearest first by road: `near` in the answer is the place it meant, and each has `travel` (`{ minutes, km }`, one way, or null with no place and for a transfer or an add-on). `near` is a town in Ghana (`accra`, `cape-coast`) or `lat,lng`, rounded to about a kilometre; part of a name, one we don't know, or a spot outside the area we work roads out for is 400. `within_minutes` (5 to 720, only with `near`) keeps what is that close, by the minutes shown | 5 min |
| `GET /api/v1/experiences[?kind=&near=&within_minutes=]` | Published products, each with `rating` (`{ average, count }` from guests who booked it and went, null until enough have; since 1.7.0, #774, D464), optionally one kind (`experience`, `meal`, `day_pass`, `stay_night`, `transfer`, `add_on`; anything else is 400), and by road from `near` as on `/stays` (1.8.0). Each has `place` (`{ lat, lng }` or null, since 1.3.0, #540, D262): where it happens, sometimes the town rather than the exact spot. Since 1.4.0 (#209, D313): `priceFrom` (a stay whose weekend or peak nights cost more; `guestPricePesewas` is then the lowest) and, for stays, `nightRates` (`weekend: { nights, pricePesewas }`, `peak: { dates, pricePesewas, minNights }`, or null). Since 1.6.0 (#866, D375), for stays: `adultsOnly` (it takes no children) and `cots` (how many, 0 for none, null when the host hasn't said) | 5 min |
| `GET /api/v1/experiences/{slug}` | One published product with its schedule (rules still in force, closed dates in the next 90 days, places only when the partner shows them) and `trust` (the month and, since #136 (version 1.2.0), the day it was tried as `triedOn`; licence and insurance validity; `checks`: each partner check in date as `kind`, `text`, `until`, `issuer`, D166) | 5 min |
| `GET /api/v1/partners` | Partners with at least one published product: slug, name, type, page, and `rating` from its products that show one (1.7.0). A host selling only its own products is listed with the site's address as its page (D322) | 5 min |
| `GET /api/v1/partners/{slug}` | One partner and its published products | 5 min |
| `GET /api/v1/trips` | Group trips anyone can join, as their organisers' pages list them (1.7.0, #1066, D416): `title`, `url`, `occasion`, `date`, `nights`, `stops` (our names for them), `organiser`, `status` (`open` or `full`), `places`, `placesLeft`, `joinBy`, `perPersonPesewas` (with every place taken), `stopsToPrice`, `hostConfirms` and `priceComplete`. At most 50, soonest first; empty while organisers are off. A person joins on the page; there is no joining through the API | 1 min |
| `GET /api/v1/guide` | The guide's places that can be booked (1.9.0, #1128, D515): `title`, `url`, `summary`, `kind`, `area`, `nearestTown`, `howLong` and the `experience` to read, price and book. One that can't be booked yet is never here, and the list is empty while the guide is off | 1 min |
| `GET /api/v1/availability?product=&date=[&days=&guests=&nights=]` | For one published product, day by day for 1 to 14 days from `date`: `open`, `on_request`, `closed`, `full` or `too_short` (a stay needing more nights from that day, with `minNights`), start times with room for the group, `fullTimes` and `soldOut` (1.5.0, #734), and the group's price, with `nightRates` when a stay's nights cost different rates (1.4.0) | never (`no-store`) |
| `POST /api/v1/quotes` | A day priced like the planner: lines with their own terms, totals, deposit, balance date, the policy, `needsQuote` (the host prices it), and `taxes`: what the total includes, as guests may see it (#549, D215; null while none are charged; bookings carry it too) | never |
| `POST /api/v1/bookings` (header `Idempotency-Key`) | Books for a person: the quote request plus `contact` and `agent: { name }`. 201 with the booking, `paymentUrl` (the booking page with its own token, given only here, for the person), and `statusUrl` and `token` (a status-only token for the agent); 200 for a retry with the same key from the same agent; 409 for a changed request, a closed or full day, or a person with 3 bookings waiting to be paid for a stop (`data.heldCap`, D230); 403 until booking opens (a signed-in sys-admin may) | never |
| `GET /api/v1/bookings/{code}?token=` | That booking with the status token: status, amounts paid, stops with their own terms, the policy, `termsAccepted`, `holdExpiresAt`; `paymentUrl` null. Wrong code or token, or the page's token: 404 | never |

Unknown slugs and drafts are 404. Bad parameters are 400 with a sentence saying what to send. Any other method than the one a path takes (and the CORS preflight OPTIONS) is 405.

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/apiV1.ts` | Every response shape, as mappers that copy named fields only (`v1ThemeSummary`, `v1ThemeDetail`, `v1Experience`, `v1ExperienceDetail`, `v1Partner`, `v1AvailabilityDay`), `V1_PATHS`, and `openApiSpec(origin)`. A column added to a table never reaches the API until it's added here and to the spec |
| `layers/catalogue/server/middleware/api-v1.ts` | For paths under `/api/v1` only: CORS (`Access-Control-Allow-Origin: *`, no credentials, `Idempotency-Key` allowed), `X-API-Version`, OPTIONS → 204, any method but POST on `/quotes` and `/bookings` and GET elsewhere → 405, and 120 requests a minute per address (`allowRequest('api-v1:<ip>', …)`, its own window, so the site isn't affected) → 429 with `Retry-After: 60` |
| `layers/catalogue/server/utils/v1Read.ts` | What the reads answer, shared with the MCP server (#120, D152): `v1Themes`, `v1ThemeBySlug`, `v1Experiences`, `v1Stays`, `v1ExperienceBySlug`, `v1Availability`. Each throws the API's own 400 or 404; the routes add the cache headers |
| `layers/catalogue/server/utils/nearQuery.ts` | `readNear()` (what `near` and `within_minutes` mean, and their refusals) and `byRoad()` (nearest first, the limit); roads are always our own estimate, never a map company's ([79](79-places.md)) |
| `layers/booking/server/utils/agentPath.ts` | The agent path's rules, shared with the MCP server: `agentQuote` (60 a minute), `agentBook` (booking open or a sys-admin, 10 a minute, the key, the body; at most 3 bookings waiting to be paid per product per contact, D230), `agentBookingStatus`, `agentKey`. A 429 gets `Retry-After: 60` from the route |
| `layers/catalogue/server/api/v1/themes/*`, `partners/*`, `experiences/index.get.ts` | Lists read `loadGeoRecords()` (the same published records as the sitemap and llms.txt, cached 10 minutes) |
| `layers/catalogue/server/api/v1/themes/[slug].get.ts`, `experiences/[slug].get.ts` | Call the site's own public endpoints (`/api/themes/:slug`, `/api/experiences/:slug`) in-process without cookies, so a sys-admin preview can never come through, and map the result. A response flagged `draft` is 404 as a second guard |
| `layers/catalogue/server/api/v1/availability.get.ts` | `v1Availability()`: loads the oldest published product with the slug (the one the pages show), its schedule rules and exceptions over the range, and runs `quoteDay()` once per day with that product as the only stop. Same date rules as the quote engine: Ghana time (UTC), from today to 18 months ahead |
| `layers/booking/server/api/v1/quotes.post.ts`, `bookings/index.post.ts`, `bookings/[code].get.ts` | The agent path (#119, D85), through `agentPath.ts`: `planDay()` and `submitBooking(…, { via: 'agent', agent })`, mapped by `v1Quote()` and `v1Booking()`. `agentKey()` turns the header into the booking's uuid key under an agent-only namespace. `v1Booking(view, { page?, status }, origin, { priceChanged? })`. The person's consent is taken by `POST /api/bookings/:code/pay` (`acceptTerms`, once, from this site's page only) |
| `layers/organisers/server/api/v1/trips/index.get.ts` | `listedTrips()` through `v1Trip()`; proven by `scripts/organiser-check.mjs` ([70](70-organisers.md)) |
| `layers/field/server/api/v1/guide/index.get.ts` | `guideLinks()` through `v1GuidePlace()`; proven by `scripts/guide-check.mjs` ([95](95-guide.md)) |
| `tests/unit/catalogue/api-v1.test.ts` | Mappers drop private fields even when the input carries them; every `V1_PATHS` entry has a route file; every `$ref` in the spec resolves; each operation documents 429 |

- **The numbers in the description are settings (#657, D270):** the hold time, the bookings one person may keep waiting, the platform's group size the host prices and how far ahead come from System → Bookings (a quote's `quoteAboveGuests`, since 1.4.0, is that day's host's own, #674): `openApiSpec(origin, words)` and `mcpTools(words)` / `mcpInstructions(words)` say them, so an agent reads what the server does. `openapi.json` is cached 5 minutes; the MCP server rebuilds its tools when the numbers change. Neither is a version change: the shapes are the same.

## Rules for changing it

- **Additive only within v1.** New optional fields and new endpoints are fine (bump `API_V1_VERSION`'s minor version and add them to the spec). Renaming or removing a field, or changing what a value means, is a v2 under `/api/v2` with v1 kept running.
- **Prices come from the engine.** `guestPricePesewas` is the stored guest price (D35) and `amountPesewas` the quote engine's (D39). Never accept an amount from a query.
- **Nothing private.** Before adding a field, ask whether a guest page already shows it. Add the field name to the private list in the unit test if it's one that must never appear.
- **The smoke test** checks the spec, a draft staying hidden, the private fields, errors, CORS, 405 and the rate limit (`.github/workflows/smoke.yml`, "public API v1").

## Measuring assistants (#122, D113)

- `layers/catalogue/shared/utils/aiTraffic.ts`: `aiAssistant()` (a tag or host to an assistant's tag), `aiReferral()` (utm_source first, else `document.referrer`), `aiCaller()` (user agent; training crawlers are `crawler`), `aiBookings()` (by month: `created_via` agent, or a known assistant as source; expired holds left out; shown by assistant or cleaned source, never the agent's free-text name), `lastMonths()`, `monthOf()`.
- `countAi(kind, client)` (`layers/catalogue/server/utils/countAi.ts`) never throws. A visit upserts `ai_traffic` (month, kind, client) +1 at once. An `api` (or `mcp`) call is only added to the process's tally (`aiTally()`, D153, #414); `flushAiCounts()` writes it as one upsert that adds each number, every minute (`layers/catalogue/server/plugins/aiCounts.ts`), on shutdown, and first thing in `GET /api/admin/ai-traffic`. A failed write keeps its counts for the next one; a crash loses at most a minute. The `/api/v1` middleware calls `countAi` for every allowed call without waiting, and the MCP server once a `tools/call` that reaches a known tool, as `mcp` (`onToolCall` in `server/mcp/run.ts`, #413); listing the tools, `initialize`, an unknown tool and a refused request count nothing. A tool doesn't go through `/api/v1`, so no call is counted twice.
- `POST /api/visits/ai { assistant }`: public, one of `AI_ASSISTANTS` or 400, 10 a minute per address (more are dropped with 204), reads nothing else. The guest layout's `rememberCameFrom()` sends it with `navigator.sendBeacon` once a tab (`sessionStorage` `senchi:ai-visit`), and `withAssistant()` makes an untagged visit's source the assistant with medium `ai`.
- `GET /api/admin/ai-traffic?months=6` (sys-admins): `{ months, names, visits, calls, bookings }`; the page is `system/ai-traffic.vue`.
- Checks: `tests/unit/catalogue/ai-traffic.test.ts`; `tests/unit/catalogue/ai-tally.test.ts` (one row per month, kind and assistant; nothing written until a flush; a failed write kept; never twice); smoke "Still signed in after a restart" (calls held in memory are written on shutdown); smoke "System → AI and agents"; `scripts/flow-check.mjs` "a guest from chatgpt.com".

## The MCP server (#120, D152)

`/mcp` serves the same API as tools an assistant can call (Claude, ChatGPT and others add it by its address; no key).

| Tool | Does what | Same as |
| --- | --- | --- |
| `list_occasions` | Every occasion that isn't hidden | `GET /themes` |
| `get_occasion` `{ slug }` | One occasion: policy, stops, FAQs | `GET /themes/{slug}` |
| `search_stays` `{ query?, near?, within_minutes?, limit? }` | Published stays, nearest first from `near`, with each one's `travel` | `GET /stays`, filtered |
| `search_experiences` `{ query?, kind?, partner?, near?, within_minutes?, limit? }` | Published products; every word of `query` in the name, description, partner or kind; at most 20 (up to 50) | `GET /experiences?kind=&near=&within_minutes=`, filtered |
| `get_experience` `{ slug }` | One product with its schedule and trust | `GET /experiences/{slug}` |
| `check_availability` `{ product, date, days?, guests?, nights? }` | Day by day, with the group's price | `GET /availability` |
| `build_quote` | v1's `QuoteRequest` | `POST /quotes` |
| `hold_and_get_payment_link` | v1's `BookingRequest` plus `idempotencyKey`; answers the booking with `paymentUrl` and the status `token`, plus `held` (false when the host prices the day: status `requested`, nothing held) and `retried` | `POST /bookings` |
| `get_booking_status` `{ code, token }` | The booking's status | `GET /bookings/{code}?token=` |

- **One set of rules.** Each tool calls the function its v1 route calls (`v1Read.ts`, `agentPath.ts`, by `server/mcp/run.ts`), so prices, holds, the booking-open gate, limits and errors are v1's. The 120 requests a minute per address are shared with `/api/v1` (`api-v1:<ip>`). A refusal (4xx) comes back as a tool result with `isError: true`, the API's sentence as text and `{ error: { statusCode, message, retryAfterSeconds?, data? } }` as `structuredContent` (`retryAfterSeconds: 60` on a limit); the key's refusal names the `idempotencyKey` argument, not v1's header. Anything else is an apology, logged by `mcpErrorLine()` as `[mcp] <tool> failed: <first line>`, never the arguments or the lines after.
- **Protocol** (`server/mcp/protocol.ts`, pure). JSON-RPC 2.0, one message per POST, one JSON answer; notifications get 202. Stateless and dual-era: a request with `io.modelcontextprotocol/protocolVersion` in `_meta` is 2026-07-28 (its `MCP-Protocol-Version`, `Mcp-Method` and, for `tools/call`, `Mcp-Name` headers must match the body, and a 2026-07-28 header needs the `_meta`: 400 with -32020; an unknown version is 400 with -32022 and `{ supported, requested }`, only the modern versions when an older one was put in `_meta`; an unknown method, `ping` included, 404 with -32601; results carry `resultType` and `serverInfo` in `_meta`; `server/discover` answers). Anything else is 2025-03-26 to 2025-11-25: `initialize` answers the version asked for (else 2025-11-25) and no `Mcp-Session-Id`. Batches only from 2025-03-26 clients (no version header; at most 20), one answer per request. GET and DELETE are 405, OPTIONS 204, CORS `*` without credentials: every Origin is valid for a public, keyless server, but a request with another site's Origin never counts as a signed-in sys-admin. Bodies over 64 KB are 413, refused on `Content-Length` before reading.
- **Arguments** come from v1's OpenAPI description (`v1InputSchema()` for a request's body and `v1QueryArgs()` for a list's `near` and `within_minutes`, in `server/mcp/tools.ts`, `$ref`s written out and `allOf` merged), so a field added to v1's request reaches the tool too. Tool order is fixed (clients cache the list).
- **Checks.** `tests/unit/booking/mcp.test.ts` (both eras, headers, errors, schemas); `scripts/mcp-check.mjs` in the smoke test (each tool against the server, the hold and its key, status tokens, 405, preflight, the shared budget).
- **Counted:** each tool call adds one to the month's `mcp` count for the assistant its user agent names (#413, D113; Measuring assistants, below).
- **Not yet:** the listing in the MCP registry, which needs the site's own domain (#460).

## The other MCP server

`/api/ops/mcp` is for 82Brands' own desks, by token, and is no part of this API ([89](89-ops-api.md)).

## Not yet

Agent-payment protocols (#121). The agent path's smoke check is `scripts/agent-check.mjs` ("Agent booking path through the public API (#119)").
