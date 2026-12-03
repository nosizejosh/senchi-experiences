# 31 Public API v1: occasions, experiences, partners and availability (#118, D55)

A read-only API under `/api/v1` that AI agents, partners' sites and anyone else can use without a key, described by an OpenAPI 3.1 document at `/api/v1/openapi.json` (linked from `/llms.txt`). It carries what the guest pages already show and nothing more: published records, guest prices from the pricing engine, the policy wording. No net rates, markups, drafts, placeholder partners, contacts or guest data. It books and holds nothing; responses carry the page to send a person to (`url`, `planUrl`).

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

Unknown slugs and drafts are 404. Bad parameters are 400 with a sentence saying what to send. Any method but GET (and the CORS preflight OPTIONS) is 405.

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/apiV1.ts` | Every response shape, as mappers that copy named fields only (`v1ThemeSummary`, `v1ThemeDetail`, `v1Experience`, `v1ExperienceDetail`, `v1Partner`, `v1AvailabilityDay`), `V1_PATHS`, and `openApiSpec(origin)`. A column added to a table never reaches the API until it's added here and to the spec |
| `layers/catalogue/server/middleware/api-v1.ts` | For paths under `/api/v1` only: CORS (`Access-Control-Allow-Origin: *`, no credentials), `X-API-Version`, OPTIONS → 204, non-GET → 405, and 120 requests a minute per address (`allowRequest('api-v1:<ip>', …)`, its own window, so the site isn't affected) → 429 with `Retry-After: 60` |
| `layers/catalogue/server/api/v1/themes/*`, `partners/*`, `experiences/index.get.ts` | Lists read `loadGeoRecords()` (the same published records as the sitemap and llms.txt, cached 10 minutes) |
| `layers/catalogue/server/api/v1/themes/[slug].get.ts`, `experiences/[slug].get.ts` | Call the site's own public endpoints (`/api/themes/:slug`, `/api/experiences/:slug`) in-process without cookies, so a sys-admin preview can never come through, and map the result. A response flagged `draft` is 404 as a second guard |
| `layers/catalogue/server/api/v1/availability.get.ts` | Loads the oldest published product with the slug (the one the pages show), its schedule rules and exceptions over the range, and runs `quoteDay()` once per day with that product as the only stop. Same date rules as the quote engine: Ghana time (UTC), from today to 18 months ahead |
| `tests/unit/catalogue/api-v1.test.ts` | Mappers drop private fields even when the input carries them; every `V1_PATHS` entry has a route file; every `$ref` in the spec resolves; each operation documents 429 |

## Rules for changing it

- **Additive only within v1.** New optional fields and new endpoints are fine (bump `API_V1_VERSION`'s minor version and add them to the spec). Renaming or removing a field, or changing what a value means, is a v2 under `/api/v2` with v1 kept running.
- **Prices come from the engine.** `guestPricePesewas` is the stored guest price (D35) and `amountPesewas` the quote engine's (D39). Never accept an amount from a query.
- **Nothing private.** Before adding a field, ask whether a guest page already shows it. Add the field name to the private list in the unit test if it's one that must never appear.
- **The smoke test** checks the spec, a draft staying hidden, the private fields, errors, CORS, 405 and the rate limit (`.github/workflows/smoke.yml`, "public API v1").

## Not yet

Quotes for a whole plan, holds and payment links for agents (D34's quote → hold → link) come with checkout in slice 3; this API only reads.
