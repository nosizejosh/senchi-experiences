# 52 Companies, rate cards and invoices

Decisions D223 and D224 (#63); team trips linked to a company D253 (#614). The manual page is [31 Companies and invoices](../manual/31-companies-and-invoices.md); the test plan is `docs/test-plans/companies-invoices.md`.

A lead 82Brands wins becomes a Company through `saveAccount()` (#1095, D439): [73](73-pipeline.md).

The host brand add-on raises its own `BRD` invoices on the same billing rules: [56](56-host-brand.md).

## Tables (migration 0061)

| Table | What | Owner |
| --- | --- | --- |
| `corporate_account` | A host's company: name, address, TIN, billing email (never logged), notes, active | the host (`organization_id`, RLS read for members) |
| `rate_card` | A company's year of prices: `valid_from` to `valid_to` inclusive (the database refuses more than 731 days; the server System → Bookings' months less a day, a year by default, `lastCardDay()`) | the host |
| `rate_card_price` | One product's unit price on a card; same-org foreign keys to the card and the product | the host |
| `invoice` | An invoice: `INV-<year>-<seq>`, `status` issued or void, the `content` copied at issue (`InvoiceContent` in `booking.ts`), `replaced_by` | the host's booking (same-org foreign keys to the booking and the company) |
| `booking.corporate_account_id` | The company a booking is for (same-org foreign key) | |
| `corporate_account.default_allowance_pesewas` | A team trip's allowance per person when the host links a plan with no budget (migration 0066, D253) | |

Only the server writes. `invoice_one_issued_idx` keeps one invoice in force per booking; `invoice_year_seq_unique` and the advisory lock `invoice.number` keep the series gapless. Cards never overlap: checked by `cardProblems()` under `select … for update` on the company row.

## The rules: `layers/booking/shared/utils/corporate.ts`

Pure, shared by the server, the pages and `tests/unit/booking/corporate.test.ts`.

| What | Where |
| --- | --- |
| A company's details | `tidyAccount()` (trim, TIN in capitals without spaces, email in lower case), `accountProblems(a, bounds)` |
| A card | `cardProblems(c, others, selfId, months)` (dates, `months` at most, no overlap, each product once, prices above 0), `lastCardDay(from, months)`, `cardOn()` |
| The bounds (#663, D273) | `companyRules.ts`: `COMPANY_RULES` (System → Bookings, `rules.companies`): allowance and team budget, a card's months, credit's days and limits. The server reads them with `rulesNow()` when a company, card, credit terms, budget or card-less link is saved; nothing saved is checked again. Each field's maximum is the database check's number (`COMPANY_LIMITS`, above the defaults since #687, D289), which is also what a record already granted is checked against. An invoice's pay link counts its days from the due day on credit when that is later than the trip (`linkDay()`) |
| The floor | `keptAt(price, { partnerPesewas, taxes })` = price − taxes in it − Paystack's fee − the partner; `floorPrice()` the lowest whole cedi with `keptAt ≥ 0`; `belowFloor()` for the refusal |
| The quote's start | `cardPrefill()`: the last quote, else card unit × units, else the catalogue's |
| A company's share of a team trip (D253) | `shareInvoice()`: the allowances and what is beyond them as two lines, each tax in proportion to the share and each line's part in proportion to the line, the last taking the rounding; `shareNote()` |
| Invoices | `invoiceNumber()`, `invoicePaid()` (paid, part, unpaid, void from what the booking received), `invoiceKey()` (what an invoice says, without the seller line), `invoiceLines()` (the PDF's fixed-width lines) |

## The server: `layers/booking/server/utils/corporate.ts`

- `productCosts()` works out each product's partner share the way the payout list does (net rate, or the guest price less the product's or partnership's commission; 0 for the host's own) and its taxes under today's settings. A card can price drafts (a team day's stops are often priced only by quote) but not unpublished products. A partner's product with no rate yet has no floor (`floorPesewas: null`) until it has one.
- `saveCard()` refuses (422) a product not the host's, an unpublished one, a price below its floor (the whole cedi `floorPrice()`, as the page shows it) (`data.below` names each with `minPesewas`) and anything `cardProblems()` finds.
- **Changing agreed prices (#779, D380):** `saveCard()` calls `keepCardChange()` (`layers/booking/server/utils/rateCards.ts`) in its transaction, under the company's lock, after the card's own rules and before it is written. It refuses a change without two-step sign-in (403), the version read (400, or 409 when it isn't the latest, a note included) or a reason (400), and keeps the rest in `setting_change` under `company.prices@<account id>`. Each row keeps the card's id, its days and each product's name and unit then. What counts is `cardChanges()` (`layers/booking/shared/utils/rateCardChange.ts`), which the page asks by too. `cardHistory()` gives the company page its `priceHistory`.
- **A product's unit under a card (#920, D411):** `agreedPrices()` lists the cards in force today or later that price a product. `PATCH products/:id` asks for a reason when **Priced** changes and there is one, refuses a card the page didn't show (`agreedSeen`, 409), and `keepUnitChange()` writes a line in each company's history and moves the card's `updated_at`, in the product's transaction. `lockCardCompanies()` takes the companies' locks before the product's, the order `saveCard()` takes them in. A card that was over and is brought back has its old units from its last history row. The other way round (#1003): the page sends each price with the unit it showed (`priceBasis`), and `saveCard()` compares it with the product's under `for share`, which a product's save waits for: 409 with what it is priced for now (`unitsMoved()`), 400 when a product new to the card comes with none.
- `cardPricesFor(booking)` returns the card's unit prices by product slug on the trip's day. The staff booking (`staffBooking()`) returns them as `cardPrices` while the booking is a request or quote; the page passes them to the quote builder as the stops' unit prices, and `quote.post.ts` compares a price with `cardPrefill()`, so a price off the card needs a reason (D104). A stop with no units of its own yet starts at the units for those of the group it is for (`groupShares()`, #915, D363).
- `setBookingCompany()` on a team trip (D253): a booking split by its budget takes the record's name into `team_budget.company` (and the plan's typed name back when unlinked); a plan with no budget gets the company's `default_allowance_pesewas`; the plan's version is bumped either way so the group page shows it. The group page reads the record's name through `linkedCompany()` (`layers/groups/server/utils/groupData.ts`), and the budget route keeps the organisers' typed name while linked.
- `contentFor()` bills the company's share on a booking with `team_budget` and `split`: payer 1's `share_pesewas` through `shareInvoice()`, `share: { payer: 1 }` and `note` in the content. `received(bookingId, payer)` then counts only that payer's payments towards their share (`ownedAmounts()`, D391) for paid, part paid and unpaid. When payer 1's share changes after issue (covering or dropping, D178), `invoicesOf()` and `invoiceDocument()` mark the invoice out of date (`outOfDate`, the PDF says so) and never paid on the old amount; issuing again replaces it. `planSplit()` refuses any split while an invoice is in force (409 naming it), and `issueInvoice()` refuses a booking split any other way than by a team budget (each person pays their own share). The receipt reads the record's name live (`teamOf()` in `receipts.ts`).
- `tripsOf()` lists a company's latest 100 bookings with what it paid: payer 1's payments on a split team booking, all of a booking's otherwise, less refunds, and on credit those on their way too (#844).
- `setBookingCompany()` refuses an ended booking (cancelled, refunded or expired; `completed` is not ended, so it can still be invoiced), an inactive company and a booking with an invoice in force.
- `issueInvoice()` refuses (409) while `NUXT_PUBLIC_SELLER_NAME` is unset (D101: the seller is configuration, never code), locks the booking, builds `contentFor()` (the lines and `taxBreakdown()` under the booking's own `tax_terms`, as `refreshBookingTaxes()` does), refuses the same content again (409), takes the next number under the lock, voids the one in force with `replaced_by` (only while it is still issued: a void that landed first wins, 409), and inserts the new one. `voidInvoice()` needs a reason and takes the booking's lock too.
- `invoiceDocument()` builds the PDF's lines with what counts as paid (`received()`: checkout's own sum, D391; on credit, `receivedFor()`), and the booking's pay link when given an origin, cut into whole pieces (`pieces()`); names, addresses and reasons wrap (`wrap()`). Once the booking has ended, `invoicePaid()` answers `ended`: nothing left, no link.
- Members can read a company's whole row through RLS, as they can a booking's contact; the app gives the billing email only to owners and admins.

## Routes

| Route | Who |
| --- | --- |
| `GET /api/host/:slug/companies` | members |
| `POST /api/host/:slug/companies`, `PUT /api/host/:slug/companies/:id` | owners, admins, sys-admins |
| `GET /api/host/:slug/companies/:id` | members (billing email only for owners and admins) |
| `POST /api/host/:slug/companies/:id/cards`, `PUT …/cards/:cardId` | owners, admins, sys-admins; new prices or days with two-step sign-in, `reason` and (`PUT`) `seenAt`, the card's `updatedAt` (D380); a product new to the card, or any on a card that is over, with its `priceBasis` (#1003) |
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

`scripts/corporate-check.mjs` (smoke step "Companies, annual rate cards and invoices"), `scripts/rate-card-change-check.mjs` and `tests/unit/booking/rate-card-change.test.ts` (#779), the team-trip section of `scripts/split-check.mjs` (D253), `tests/unit/booking/corporate.test.ts`, the RLS rows in `scripts/rls-cross-tenant.mjs`, and the cross-tenant routes in `scripts/api-cross-tenant.mjs`.

## Company booking links (D256, #585)

- `company_link` (migration 0069): a company's link, `token_hash` (SHA-256 of the 32-character token; the token itself is never kept), `expires_on`, `ended_at`; one live link per company (`company_link_one_live_idx`). RLS read for the host's members.
- `layers/booking/server/utils/companyLinks.ts`: `makeLink()` (ends the live one, last day = the card in force's, else a year), `endLink()`, `linkOf()` (the page's last day, never the token), `resolveLink()` (live, within its day, the company active), `linkPrices()` (the card's unit prices on a day by product id). Shared: `layers/booking/shared/utils/companyLink.ts` (`COMPANY_TOKEN`, what the phone keeps in localStorage, `companyToken()`).
- **Pricing:** `planDay()` (`planQuote.ts`) takes `company` (the token) with every request: an ended or unknown one is 410 (`data.companyLink = 'ended'`, the planner forgets it); a live one prices each of its host's stops on the card at the card's unit price (`priceOf()`), takes no offer code or partner link, and answers `company`. The quote route says only the company's name. `submitBooking()` names the booking for the company when its host is the link's.
- **A booking already named for a company** (#1013, D414): `planDay()`'s `agreed` (`AgreedWith`, from the server only, never the request) prices from the card without the token. Weather changes use it; changing the date doesn't (`planMove()`: the catalogue's price, or the one it has).
- **The planner's lists (#641, D285):** `POST /api/plan/company-prices` (`{ company, date }` → `{ prices: { slug: pesewas } }`, the link's host's published products on the card that day) feeds `useCompanyPrices()`, which the swap and add sheets and the Keep or skip cards read; `POST /api/stays/suggest` is the GET plus `company` and passes the card to `stayOptions()` (`agreed`), so stays are ranked and priced at it. The token goes only in a body.
- **Pages:** `/c/[token]` (guest, `noindex`) checks the link with `GET /api/company-links/:token` (name and last day only, 30 a minute per address) and keeps it on the phone; the planner (`plan/[theme]/index.vue`, `ideas.vue`) sends it, not for a group's shared plan. The company page's **Booking link** card makes and ends it.
- **Routes:** `POST`/`DELETE /api/host/:slug/companies/:id/link` (owners, admins, sys-admins).
- **Checks:** `scripts/company-link-check.mjs` (smoke step "Company booking links", company group), `tests/unit/booking/company-link.test.ts`, the link lines in `api-cross-tenant.mjs` and `rls-cross-tenant.mjs`.

## Emailing an invoice (D255, #584)

- `invoice.last_sent_at` and `sent_count` (migration 0068).
- `sendInvoice()` (`layers/booking/server/utils/corporate.ts`) locks the invoice row, refuses a void invoice, an ended booking, a company with no billing email and a send in the last 10 minutes (`INVOICE_RESEND_MINUTES`), and claims the send (stamps `last_sent_at`, counts it) before sending, so two taps send once. It builds the owner's PDF (`invoiceDocument()` with the origin, so the pay link is in it) and the words (`invoiceEmail()`, shared), and sends through `resendInstance` (D88) with the PDF attached: `held` when the outbox holds it, `sent`, or `failed` (502, and the claim is given back). Audited `invoice.sent` with the number and the result, never the address.
- Route: `POST /api/host/:slug/invoices/:number/send` (owners, admins, sys-admins; `confirm: true`). The staff booking gives the billing email to owners and admins only, for the window.
- Checks: the emailing lines in `scripts/corporate-check.mjs` (held, not twice, a member 403, signed out 401, no address in the log or audit, a refused send given back) and `api-cross-tenant.mjs`.

## Credit terms (D254, #583)

- **Tables (migration 0067):** `corporate_account.credit_days` and `credit_limit_pesewas` (both or neither; 1 to 120 days, GH₵1 to GH₵10,000,000 since migration 0087: the outer limits of System → Bookings' bounds, D273, D289); `booking.on_credit_at` and `credit_due_on`; `bank_transfer` (a booking's transfers: amount, `received_on`, `bank_reference`, `status` received or reversed with the reason; RLS read for the host's members, the server writes).
- **Rules:** `layers/booking/shared/utils/credit.ts`: `creditProblems()`, `creditDueOn()` (the trip's last day plus the days), `creditLeft()`, `creditRefusal()` (why a booking can't go on credit), `transferRefusal()`. Tests: `tests/unit/booking/credit.test.ts`.
- **Server:** `layers/booking/server/utils/credit.ts`. `confirmOnCredit()` locks the booking, then the company (`for update`, so two bookings can't use the same credit), checks `creditRefusal()` with `creditOwed()` (the company's other bookings on credit, less what they received; a refund on its way, or a payment held to be sent back, isn't received, #791, D342), checks the total staff saw, takes the places with `takePlaces()` (from `settleCharge.ts`), accepts the lines, starts a partner's clock, and sets `confirmed` or `awaiting_partner` with `credit_due_on` as `balance_due_date` too, so Today and the late alerts follow it. `recordTransfer()` and `reverseTransfer()` work under the booking's lock and move it to `paid` and back. `mustBeHosts()` answers 404 for another host's booking, company or transfer before any role or two-step check.
- **Money:** bank transfers count as received wherever paid is decided for a booking on credit: `advanceAfterPayment()` and `refundIfOwed()` (`settleCharge.ts`), the pay link (`startCheckout()` asks for everything left, by `receivedFor()`, so a refund on its way is asked for again as D342 counts it, and the booking page's Pay says the same), invoices (`received()`; the PDF says "On credit: due in full by"), the company's trips, and the staff lists' net (`netSql`), the message staff send (`bookingMessages.ts`) and the receipt's "Paid so far". On any other booking a refund on its way still counts as kept there, as its pay link never asks for it again. `matchCreditPaid()` (`refundSettle.ts`, #899) keeps the status with the money: a refund that starts (`sendRefund()`, whoever asked) takes a `paid` booking back to `confirmed`, and one that fails makes it `paid` again, by the pay link's own sum; a late payment's failed refund never does, as that money is still to go back. While it is `confirmed`, `hostStops.ts` and `TRIP_DONE` (`referrals.ts`) wait for it.
- **Routes:** `PUT /api/host/:slug/companies/:id/credit` (sys-admin, two-step), `POST /api/host/:slug/bookings/:code/credit` (owners and admins, two-step, `confirm: true`, `expectPesewas`), `POST /api/host/:slug/bookings/:code/transfers` (sys-admin, two-step, `seen: true`), `POST /api/host/:slug/transfers/:id/reverse` (sys-admin, two-step, a reason).
- **Checks:** `scripts/credit-check.mjs` (smoke step "Credit terms and bank transfers", company group), the credit lines in `api-cross-tenant.mjs` and `rls-cross-tenant.mjs`.

## Reminders to a company on credit (D286, #633)

- `booking.credit_reminders` (migration 0084): `{ before?, after? }`, each `{ status, at, invoice?, why? }`, `status` one of `sending`, `sent`, `held`, `failed`, `not_sent`.
- **Rules:** `layers/booking/shared/utils/companyReminder.ts`: `companyReminderDue()` (which is due today, from the four `company…` fields of `rules.reminders`), `companyReminderEmail()`, `companyReminderWords()` (the Company card's line).
- **Job:** `companies.remind`, every minute (`layers/booking/server/plugins/companyReminders.ts` → `remindCompanies()`, `companyReminders.ts`). Claims under the booking's lock, builds the owner's PDF with `invoiceDocument()`, sends through `resendInstance`; an answer without a status from the email service leaves the claim `sending`, so it is never sent twice; a claim whose booking turns out paid is taken off again, so a transfer reversed within the days still gets its reminder.
- **Checks:** the reminders section of `scripts/credit-check.mjs`, `tests/unit/booking/company-reminder.test.ts`.

## Cancelling a booking on credit (D287, #632)

- **The switch:** `rules.companies` `cancelCharge`: `by_hand` (default) or `invoice`. Read before the transaction (`creditCancelMode()`).
- **Tables (migration 0085):** `booking.cancel_charge_pesewas` (null: standing, or settled by hand; 0: nothing charged; a check allows it only on a cancelled or refunded booking on credit) and `bank_transfer.direction` (`in`, `out` for money paid back). `credit_due_on` becomes the charge's day.
- **Rules:** `layers/booking/shared/utils/credit.ts`: `creditCancelMoney()` (charge, refund by Paystack, back by bank, left), `chargeDueOn()`, `owedInAll()` (a booking's total, or an ended one's charge), `byHandMoney()` (what Finance does when the setting is off), `transfersToPayBack()`, `paybackRefusal()`; `chargeInvoice()` in `corporate.ts`; `planCancel()` gives `termsKeepPesewas`, what the terms keep whatever was paid.
- **Server:** `cancelBooking()` → `settleCreditCancel()` (`corporate.ts`) in the cancellation's own transaction: keeps the charge and its day, voids or replaces the invoice (`placeInvoice()`), clears the trip's reminders. `answerLine()` does the same with 0 on a partner's no. `recordPayback()` (`credit.ts`). `transfersPesewas()` takes paybacks off, and so do the SQL sums in `creditOwed()`, `tripsOf()`, `netSql` and `monthlyTotals()` (D319): a new sum of `bank_transfer` must read `direction`.
- **Settled by hand (#801, D369):** `byHandEnded()` (ended, on credit, `cancel_charge_pesewas` null). `recordTransfer()` and `recordPayback()` take what Finance did by bank within `byHandRoom()`; `creditView().byHand` gives the card those two limits. No charge, no notice, nothing owed.
- **Its shares on the payout list (#921, D394):** `chargeShares.ts`. `recordTransfer()` with `shares: true`, or `POST /api/host/:slug/bookings/:code/charge-shares` (`on`; sys-admin, two-step), sets `booking.charge_shares_at` (migration 0124); `candidates()` and `ownStops()` read it, and with `asIfListed` say what each would be owed. `recordPayback()` and `reverseTransfer()` clear it when nothing is left in by bank (`clearShares()`), and the stops come off any payout still to pay (`docs/code/38-payouts.md`). The tick starts as `rules.companies` `bankShares` says, and off once some of the charge is in.
- **Paying it:** `startCheckout()` asks for what is left of the charge; `advanceAfterPayment()` leaves the booking cancelled; `refundIfOwed()` gives back what came in above the charge, through `refundExtraOnce()`: any refund of a **part** of a payment goes through it, so two settlements of the same payment send it once. `raiseTransferBack()` and `clearTransferBack()` (`transferBack.ts`) keep a transfer to pay back on Josh's list. An invoice's `content.cancellation` is what keeps it open on an ended booking. A stop between the change and its item is caught by `raiseTransfersOwed()` in the payment sweep (#847, D368), except on a booking settled by hand.
- **Route:** `POST /api/host/:slug/bookings/:code/paybacks` (sys-admin, two-step, `sent: true`); `cancel` takes `expectChargePesewas`.
- **Checks:** `scripts/credit-cancel-check.mjs` (smoke step "Cancelling a booking on credit", company group), `tests/unit/booking/credit-cancel.test.ts`, the payback line in `api-cross-tenant.mjs`.
