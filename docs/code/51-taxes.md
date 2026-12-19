# 51 Taxes and withholding tax

Decisions D215 and D216 (#549). Every tax is a setting in **System → Taxes**; prices include taxes; every bill itemises them. The guest manual page is [30 Taxes](../manual/30-taxes.md); the test plan is `docs/test-plans/taxes.md`.

## The rules: `layers/catalogue/shared/utils/tax.ts`

One file, shared by the server and the pages, so a page's preview and the server's figures can't drift.

| What | Where |
| --- | --- |
| Taxes and item kinds | `TAX_KEYS` (vat, nhil, getfund, tourism), `ITEM_KINDS` (a product's `kind`: stay_night, day_pass, experience, meal, transfer, add_on) |
| The settings | `TaxSettings`, `DEFAULT_TAX_SETTINGS` (all off; VAT 15%, NHIL 2.5%, GETFund 2.5% on every kind; tourism levy 1% on stays, day passes, experiences and meals; withholding 7.5/3/5/7.5% from GH₵2,000 a year), `taxWithDefaults()` (fills gaps when the stored JSON is older), `taxProblems()` (bounds), `taxDiff()` (the review and the history) |
| A price split | `taxesFor(kind, s)` the taxes on a kind while they're on; `splitInclusive(amount, taxes)`: amount before taxes B = round(P ÷ (1 + Σ rates)); each tax round(B × rate); any remainder goes into B, so B + taxes = P exactly |
| A bill | `taxBreakdown(lines, discount, s)`: money off is shared across priced lines in proportion (the last line takes the remainder), then each line is split by its kind. Returns `{ totalPesewas, netPesewas, taxes, lines }` |
| What guests see | `guestTaxes(breakdown, show)`: `null` when there are no taxes; otherwise the lines guests may see, summed over the kinds they may see, and `more: true` when anything was left out ("Includes (other) taxes and levies") |
| Withholding | `withholdingOn(due, payee, yearBefore, w)`: nothing until `yearBefore + due` passes the threshold, then the whole amount at the payee's rate, rounded down; `exempt` withholds nothing |

Unit tests: `tests/unit/catalogue/tax.test.ts`.

## Settings: `layers/catalogue/server/utils/taxSettings.ts`

Stored in `platform_setting` under `taxes`, like the codes settings (doc 45). `getTaxSettings()` keeps them 15 seconds per server process. `saveTaxSettings()` checks `taxProblems()` (422), a reason of 3 to 300 characters (400), the version read (`basedOn`, 409), takes an advisory lock, writes `setting_change` and audits `taxes.settings_changed`.

Routes: `GET /api/admin/taxes` (sys-admins: the settings and the history), `PUT /api/admin/taxes` (sys-admins with two-step sign-in, `requireMoneyAdmin`). The page is `layers/catalogue/app/pages/admin/[tenant_slug]/system/taxes.vue`, with a worked example built from the same functions.

## Where the taxes go

- **Quotes** (`planQuote.ts`): each stop carries its product's kind; the quote returns `taxes` (the breakdown) and `taxSettings`. `POST /api/plan/quote` gives guests `guestTaxes()`. So do the public API's quotes and bookings (`v1Quote()`, `v1Booking()`, the `taxes` field in the OpenAPI spec; agents and MCP get the same lines as guests).
- **Bookings** (`submitBooking.ts`): the booking copies `tax_terms` (the settings) and `tax_breakdown`. `refreshBookingTaxes(tx, bookingId)` (`layers/booking/server/utils/bookingTaxes.ts`) works it out again from the booking's own terms when its total changes: a host's quote (`sendQuote.ts`) and a move (`moveBooking.ts`). A booking made before taxes existed has no terms: all off.
- **Bills:** the Book sheet and the booking page show `<TaxLines>` (`layers/booking/app/components/TaxLines.vue`, a guest component: no Nuxt UI). `bookingView.ts` applies today's `show` settings to the booking's own breakdown, so hiding a tax changes what's shown, never what's owed. The staff booking (`staffBookings.ts`) shows every tax and the amount before taxes.
- **Receipts** (`receipt.ts`, `receipts.ts`): with `show.receiptsAll` the email lists every tax ("The total of X includes:"); the seller line adds the TIN while the booking's terms have VAT on. The SMS names the total and links to the bill.
- **Margins:** `marginParts()` (`pricing.ts`) splits a unit price into taxes, Paystack's fee, the partner and what we keep; the pricing page shows it. `marginOfBooking()` (`codes.ts`) takes the taxes out of an affiliate's margin, worked out with `taxBreakdown()` under the booking's terms so money off is shared the same way.
- **Monthly totals** (`monthlyTotals.ts`): the `taxed` step gives each payment its share of its booking's taxes (payment ÷ total × taxes) and takes refunds' share back out; payments by a gift card taxed at the sale are left out. Kept subtracts taxes; the CSV's last column is `taxes_ghs`.
- **The rest of the totals** (#568, D225): `taxesIncluded(guestTaxes, part?)` gives one "includes" amount (null when a tax is hidden from guests) for the planner's dock (`/plan/[theme]`, `/plan/[theme]/ideas`) and, shared by `sharesIncluded()` (the last share takes the remainder, so they add up), each share on the group page once booked (`splitView()` returns `taxes` and each payer's `includes`). `taxesPart()` scales the lines to a refund's part of the total for refund receipts (`refundTaxes`; none for a card taxed at its sale, nor for money going straight back, `overpaid` and `late_payment`). `cardSaleRates()` (server) gives /gift the labels and rates of the taxes guests see on the card's kind and one `otherRateBp` for the rest, never naming a hidden tax or sending the settings; `cardSaleTaxes()` splits the chosen amount the way the card is split at issue (a unit test proves they match). `bookingView()` marks payments by such cards `taxedAtSale` and the page counts them less refunds; their payment receipts say so (`cardTaxedAtSale`); `recordAffiliateEarnings()` takes that part out of the taxes it subtracts (`taxesLessCardPart()`, `codes.ts`, to the nearest pesewa).
- **Gift cards** (`giftCards.ts`): with `giftCards.taxAt = 'sale'` the card stores `tax_breakdown` at issue, taxed as `saleKind`, and its page shows it. A card's months of 0 means no end date (`NO_END`, `9999-12-31`).

## Withholding: `payoutList.ts`, `referrals.ts`

At the end of every build, `buildPayouts()` calls `withholdOn()` on every owed payout (not only those that got new stops), so a change of settings or of a partner's kind reaches them: the payee's kind (`withholding.partners[id]`, else services), the year so far (`payeeYear()`: this payee's paid payouts this calendar year from every host, plus the paid earnings of any affiliate that is this partner, #568, D225) and the rate. The payout stores `wht_kind`, `wht_rate_bp` and `withheld_pesewas` (a check keeps withheld between 0 and the amount). Pay now, the transfer, `checkPayout` and Mark paid all use `amount − withheld`, and Mark paid and Pay now compare the page's `expectPesewas` to it. Statements (`statementPayouts()`, `payouts.ts`) and the partner's Money page itemise due, withheld and sent.

`markAffiliatePaid()` (and the Affiliates list's preview) withholds on an affiliate's total the same way, counting the year with `payeeYear()` (its earnings, and its partner's payouts if it is one) (individuals' rate unless the affiliate is a partner organisation), refuses (409) unless the page's `expectPesewas` is what's left to send now, takes the payout list's lock (`payouts.build`) and, for an affiliate that is a partner, works out its owed payouts' withholding again at once (`rewithholdPartner()`), shares the withholding across the earnings in proportion (the largest takes the remainder) and returns what was withheld and sent. Partner Home's unpaid total is what they'll receive, after withholding.

**Withheld for GRA** (#555): `withheldMonthly()` (`layers/booking/server/utils/withheld.ts`) sums paid payouts by `paid_at` month and paid affiliate earnings by their `paid_at` month, per payee (an affiliate that is a partner organisation is that organisation, D225; a person is its own payee), only payments that had tax withheld (D226), with how many, what was due on them, what was withheld and the rates. One affiliate payment (one reference, one moment: `markAffiliatePaid()` stamps every earning with the same `paidAt`) counts once. `withheldMonths()` and `withheldCsv()` (`layers/booking/shared/utils/withheld.ts`, unit-tested in `tests/unit/booking/withheld.test.ts`) add every month in the range, the day to remit by (`remitBy()`: the 15th of the next month) and the CSV. Route: `GET /api/admin/withheld?from=YYYY-MM&to=YYYY-MM&format=json|csv` (sys-admins, at most 24 months). Shown by `AdminWithheldMonthly.vue` on System → Taxes.

**Payee TINs** (#606, D257): `organization.tax_id` and `affiliate.tax_id` (migration 0070), read by `withheldMonthly()` as each payee's `tin` (the organisation's for a partner and for an affiliate that is one) and written to the CSV's `payee_tin` column. `tidyPayeeTin()` (shared) accepts a GRA TIN (a capital letter and 10 digits) or a Ghana Card PIN (`GHA-` 9 digits `-` 1 digit), in capitals without spaces. `PUT /api/admin/payees/tin` (a sys-admin with two-step sign-in) sets or clears it; an affiliate that is a partner organisation is refused (409, set the organisation's); the audit says `payee.tin_set` or `payee.tin_cleared`, never the number. Checked in `scripts/tax-check.mjs`.

## Checks

- `scripts/tax-check.mjs` (smoke step "Taxes as settings"): who may read and save; VAT needs the TIN; a reason; stale saves; all off changes nothing; on, the same GH₵500 splits into 61.98, 10.33, 10.33 and 4.13, on the site and in an agent's /api/v1 quote; the booking keeps its breakdown through a rate change; a move at a new price recomputes it; hidden taxes and a hidden breakdown; Kept exactly and the CSV column; withholding on the payout list, a rebuild after a partner is marked exempt and back, Mark paid and the statement.
- `tests/unit/catalogue/tax.test.ts`, `tests/unit/catalogue/tax-itemise.test.ts` (#568), `tests/unit/booking/receipt.test.ts`, `tests/unit/booking/totals.test.ts`, `tests/unit/booking/codes.test.ts`.
