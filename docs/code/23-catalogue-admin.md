# 23 Catalogue admin (#28)

Back-office screens for a host's partners, products and schedules. Layer `layers/catalogue`. User guide: `docs/manual/09-catalogue.md`.

## Pages

| Address | File | What |
| --- | --- | --- |
| `/admin/<host>/catalogue` | `app/pages/admin/[tenant_slug]/catalogue/index.vue` | Products tab (table: partner rate with Estimate badge, guest price, ready-to-publish count) and Partners tab (cards). New product; new partner for sys-admins |
| `/admin/<host>/catalogue/products/<id>` | `…/products/[id].vue` | Details, price with a live guest price and margin, included and logistics, schedule rules and closed dates, publishing checks with the reasons it can't publish yet |
| `/admin/<host>/catalogue/partners/<id>` | `…/partners/[id].vue` | Agreement terms (rate basis, commission, rates fixed until, cancellation scale, guest-data days, estimates flag, status) and partner details (type, WhatsApp, payout method and Paystack recipient code) and **Licences and checks** (#136, D166: record with a document from Files, archive, history) |

The **Catalogue** menu item shows only in host organisations.

## API (signed in; the organisation comes from the URL)

All routes are under `/api/host/:slug/…` and start with `requireHostAccess()` (`server/utils/hostCatalogue.ts`):
- the organisation must exist and be a host (otherwise 404);
- the user must be a member, or a sys-admin (otherwise 403);
- writes need owner or admin (otherwise 403).

| Route | Does |
| --- | --- |
| `GET partners`, `GET partners/:id` | Partnerships with partner details and product counts |
| `POST partners` | **Sys-admin only** (creating an organisation is a platform act, D24): partner organisation with join history, profile and a partnership with the D9 scale |
| `PATCH partners/:id` | Agreement and profile. Phone numbers are normalised to `+233…`; payout is a `RCP_…` code only; the audit log records field names only |
| `PUT partners/:id/answer-hours` | One partner's own time to answer, or null for the host's window: the owner or a sys-admin with two-step sign-in, a reason and the value read (#677, D280; in `layers/booking`) |
| `GET products`, `GET products/:id` | With `margin` and `blockers`; the detail includes rules and closed dates |
| `POST products` | Draft, under one of this host's partnerships or supplied by the host itself |
| `PATCH products/:id` | `photos` are checked by `cleanPhotos()` (400 with the reason): links, and uploads the product already has (#744). **A changed price** (`pricesToExplain()`, `shared/utils/priceChange.ts`) needs two-step sign-in, `seenAt` and `reason`, and is kept under `product.price@<id>` in `setting_change` in the same transaction (#710, D326); `reprice: true` works the guest price out again after a new fee or agreement, and any other save leaves it alone (D327). What a product is priced by, when a company's rate card prices it, asks the same even on a draft (#920, D411; `docs/code/52-companies-and-invoices.md`). **Only the server works out the guest price**; the request can't set it. `tested: true` stamps today and the user. `status: published` returns 422 with `blockers` unless every check passes; the database refuses it too (`product_publish_check`). Saving a product already on sale is refused only for a blocker the save adds, and a new price needs every check (`saveBlockers()`, #618, D281) |
| `POST products/:id/rules`, `DELETE …/rules/:ruleId` | Days, start times (Ghana time), places per slot, valid from and to, and for stays `minNights` (1 to 30, optional) for arrivals on those days (#215) |
| `POST products/:id/exceptions`, `DELETE …/exceptions/:exId` | A closed date or a changed capacity; one per product per day. Saving over one the partner closed makes it the host's (#745) |

Every change writes an audit entry (`category: catalogue`).

## Partners' own days and closed dates (#745, D325)

`layers/catalogue/server/utils/partnerSchedule.ts`, for experiences, meals and extras priced by the person or group (`canChange()`), under an agreement in force. The organisation is the partner's; pages under `/admin/<partner>/partner/experiences/days/<product>`.

| Route | Does |
| --- | --- |
| `GET /api/partner/:slug/products/:id/schedule` | The sets of days still to come, closed dates and whose they are, departures booked (numbers only), `version`, and `daysAreMine` (the host rule `rules.partner-schedule`) |
| `PUT …/schedule` | `{ version, rules: [{ id, days, times }] }`, whole: `nextRules()` keeps each set's places and dates; one left out goes; at least one stays. 409 on another version, 403 where the host sets the days |
| `POST …/closed` | `{ from, to }`, up to 62 days, today to the last bookable day |
| `DELETE …/closed/:exId` | Opens one the partner closed; the host's is 404 |

Each locks the product, remakes its slots before answering (`syncSlots()`, one at a time for a product under an advisory lock), clears the public caches, audits (`schedule.partner_days`, `partner_closed`, `partner_opened`) and emails the host's owners and admins (`schedule.host_told`). At most 30 changes an hour for a partner.

## Price and publishing rules (shared by the page and the server)

- `shared/utils/pricing.ts`: `guestPricePesewas()` and `marginPesewas()` (D35). The page shows the same figure the server will save.
- `shared/utils/productRules.ts`: `publishBlockers()`. A product can't be published until:
  - the rate is in writing and no longer an estimate;
  - the partner's terms are on file;
  - it has been tested in person;
  - it has a guest price;
  - every required partner check on file and in date, and for water and tour products insurance and a licence among them (`checkBlockers()`, D166);
  - its partnership is active.
- `saveBlockers()`, in the same file (#618, D281): a product already on sale can be saved with a blocker it already had, unless its price changes.

## Not yet

- **File upload** for agreements, Schedule A and B, licences: each organisation's Files (#267, D164); a partner check links its document (#136).
- **Licence-expiry reminders and automatic unpublish:** done in #136 (D167): Home's Licences and checks card and the nightly `catalogue.partner-checks` job. Emailing the reminders waits for live messages (#518).

## Checks

- **Scripts:** `price-change-check.mjs` (#710), `partner-photos-days-check.mjs` (#744, #745).
- **Unit:** `price-change.test.ts`, `partner-schedule.test.ts`; `tests/unit/catalogue/pricing.test.ts` covers worked prices, whole-cedi rounding over 375 rates, the commission basis, margins and every publishing blocker.
- **Smoke:**
  - signed out → 401;
  - a user outside the host → 403, for reads and writes;
  - a platform organisation → 404;
  - the list works for a sys-admin and contains no phone numbers;
  - publishing the seeded Dodi cruise → 422, and it stays a draft.
- **By hand (this pull request), on a local production build:**
  - pricing the Dodi cruise at GH₵300 showed GH₵352 live;
  - after the checks and "Mark tested today", Save and publish worked;
  - the guest page and the Dodi partner page then answered 200.
