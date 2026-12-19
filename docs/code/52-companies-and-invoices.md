# 52 Companies, rate cards and invoices

Decisions D223 and D224 (#63). The manual page is [31 Companies and invoices](../manual/31-companies-and-invoices.md); the test plan is `docs/test-plans/companies-invoices.md`.

## Tables (migration 0060)

| Table | What | Owner |
| --- | --- | --- |
| `corporate_account` | A host's company: name, address, TIN, billing email (never logged), notes, active | the host (`organization_id`, RLS read for members) |
| `rate_card` | A company's year of prices: `valid_from` to `valid_to` inclusive (the database refuses more than 366 days; the server a year less a day, `lastCardDay()`) | the host |
| `rate_card_price` | One product's unit price on a card; same-org foreign keys to the card and the product | the host |
| `invoice` | An invoice: `INV-<year>-<seq>`, `status` issued or void, the `content` copied at issue (`InvoiceContent` in `booking.ts`), `replaced_by` | the host's booking (same-org foreign keys to the booking and the company) |
| `booking.corporate_account_id` | The company a booking is for (same-org foreign key) | |

Only the server writes. `invoice_one_issued_idx` keeps one invoice in force per booking; `invoice_year_seq_unique` and the advisory lock `invoice.number` keep the series gapless. Cards never overlap: checked by `cardProblems()` under `select … for update` on the company row.

## The rules: `layers/booking/shared/utils/corporate.ts`

Pure, shared by the server, the pages and `tests/unit/booking/corporate.test.ts`.

| What | Where |
| --- | --- |
| A company's details | `tidyAccount()` (trim, TIN in capitals without spaces, email in lower case), `accountProblems()` |
| A card | `cardProblems()` (dates, a year at most, no overlap, each product once, prices above 0), `lastCardDay()`, `cardOn()` |
| The floor | `keptAt(price, { partnerPesewas, taxes })` = price − taxes in it − Paystack's fee − the partner; `floorPrice()` the lowest whole cedi with `keptAt ≥ 0`; `belowFloor()` for the refusal |
| The quote's start | `cardPrefill()`: the last quote, else card unit × units, else the catalogue's |
| Invoices | `invoiceNumber()`, `invoicePaid()` (paid, part, unpaid, void from what the booking received), `invoiceKey()` (what an invoice says, without the seller line), `invoiceLines()` (the PDF's fixed-width lines) |

## The server: `layers/booking/server/utils/corporate.ts`

- `productCosts()` works out each product's partner share the way the payout list does (net rate, or the guest price less the product's or partnership's commission; 0 for the host's own) and its taxes under today's settings. A card can price drafts (a team day's stops are often priced only by quote) but not unpublished products. A partner's product with no rate yet has no floor (`floorPesewas: null`) until it has one.
- `saveCard()` refuses (422) a product not the host's, an unpublished one, a price below its floor (the whole cedi `floorPrice()`, as the page shows it) (`data.below` names each with `minPesewas`) and anything `cardProblems()` finds.
- `cardPricesFor(booking)` returns the card's unit prices by product slug on the trip's day. The staff booking (`staffBooking()`) returns them as `cardPrices` while the booking is a request or quote; the page passes them to the quote builder as the stops' unit prices, and `quote.post.ts` compares a price with `cardPrefill()`, so a price off the card needs a reason (D104).
- `setBookingCompany()` refuses an ended booking (cancelled, refunded or expired; `completed` is not ended, so it can still be invoiced), an inactive company and a booking with an invoice in force.
- `issueInvoice()` refuses (409) while `NUXT_PUBLIC_SELLER_NAME` is unset (D101: the seller is configuration, never code), locks the booking, builds `contentFor()` (the lines and `taxBreakdown()` under the booking's own `tax_terms`, as `refreshBookingTaxes()` does), refuses the same content again (409), takes the next number under the lock, voids the one in force with `replaced_by` (only while it is still issued: a void that landed first wins, 409), and inserts the new one. `voidInvoice()` needs a reason and takes the booking's lock too.
- `invoiceDocument()` builds the PDF's lines with what the booking has received (`bookingMoney()`), and the booking's pay link when given an origin, cut into whole pieces (`pieces()`); names, addresses and reasons wrap (`wrap()`). Once the booking has ended, `invoicePaid()` answers `ended`: nothing left, no link.
- Members can read a company's whole row through RLS, as they can a booking's contact; the app gives the billing email only to owners and admins.

## Routes

| Route | Who |
| --- | --- |
| `GET /api/host/:slug/companies` | members |
| `POST /api/host/:slug/companies`, `PUT /api/host/:slug/companies/:id` | owners, admins, sys-admins |
| `GET /api/host/:slug/companies/:id` | members (billing email only for owners and admins) |
| `POST /api/host/:slug/companies/:id/cards`, `PUT …/cards/:cardId` | owners, admins, sys-admins |
| `POST /api/host/:slug/bookings/:code/company` | owners, admins, sys-admins |
| `POST /api/host/:slug/bookings/:code/invoices` | owners, admins, sys-admins |
| `GET /api/host/:slug/invoices/:number` (PDF) | members; the pay link only for owners and admins |
| `POST /api/host/:slug/invoices/:number/void` | owners, admins, sys-admins |
| `GET /api/bookings/:code/invoice?token=` (PDF) | anyone with the booking's signed token; 404 without an invoice in force |

Another host's company, card, booking or invoice is 404 (`scripts/api-cross-tenant.mjs`).

## Pages

- `/admin/[tenant_slug]/companies` and `/admin/[tenant_slug]/companies/[id]` (Companies in the host menu).
- The booking page's **Company** card: `AdminBookingCompany.vue`.
- The guest's booking page links the invoice in force (`bookingView().invoice`).

## Checks

`scripts/corporate-check.mjs` (smoke step "Companies, rate cards and invoices"), `tests/unit/booking/corporate.test.ts`, the RLS rows in `scripts/rls-cross-tenant.mjs`, and the cross-tenant routes in `scripts/api-cross-tenant.mjs`.
