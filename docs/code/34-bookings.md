# 34 Bookings: submit, holds, idempotency, the guest's link

Slice 3 (#35, D69). The booking layer is `layers/booking`. It owns the `booking`, `booking_line` and `hold` tables (`server/database/schema/booking.ts`) and the routes under `/api/bookings`.

## Submit: `POST /api/bookings`

Body: the quote request (`theme`, `date`, `guests`, `nights?`, `stops?`, as `POST /api/plan/quote`) plus:

| Field | Meaning |
| --- | --- |
| `idempotencyKey` | A UUID the phone makes once per submission and resends on every retry |
| `contact` | `{ name, phone?, email? }`; a phone or an email. Ghana numbers are stored as `+233…` |
| `acceptTerms` | Must be `true` |
| `times` | `{ "<product slug>": "HH:MM" }`: the departure picked, where a stop runs more than once a day |
| `expectedTotalPesewas` | The total the guest was shown; the answer says `priceChanged` if the server's differs |

Nothing in the body sets an amount. `submitBooking()` (`layers/booking/server/utils/submitBooking.ts`):

1. If the key already has a booking: same request (sha256 of the trip and contact) → that booking, 200; different → 409.
2. Prices the day with `planDay()` (`layers/catalogue/server/utils/planQuote.ts`), the same function the quote route uses. A closed, full or too-short stop → 409 with the lines.
3. Works out the host (every published stop must come from one host) and the starting status: `awaiting_payment`, or `requested` when the occasion books by quote or a stop has no price yet (`startingStatus()`).
4. In one transaction: inserts the booking (`ON CONFLICT (idempotency_key) DO NOTHING`, so a double tap waits for the first and returns it), its lines, and for `awaiting_payment` the holds:
   - `holdNeeds()` says what each line holds: people, groups or cars on one departure, or rooms on each night of a stay (at its check-in time when the rule has one). A stop with no schedule holds nothing.
   - Missing slots (past the `slotDays` the nightly job makes, or before it ran) are made from the same rules.
   - Every candidate slot is locked with `SELECT … FOR UPDATE` in id order, then free space is read: `capacity − booked − sum(active holds with expires_at > now())`. `allocate()` places each need, taking the earliest departure with room when none was picked; if any stop doesn't fit the whole transaction rolls back and the answer is 409 `{ data: { full: [slugs] } }`.
   - Holds expire `holdMinutes` (System → Bookings, 15 by default, #657) after the transaction's own `now()`; the booking's `hold_expires_at` is the same time, so a booking keeps the hold it was given when the setting changes.
   - Before the slots are locked, a guest's or agent's booking is refused (409, `data.heldCap`) if its contact (phone or email) already has `holdsPerContact` (System → Bookings, 3 by default) bookings waiting to be paid with live holds on one of its products (#496, D230), under a transaction lock per contact. A signed-in sys-admin booking through the site isn't capped.
5. Writes an audit row `booking.submitted` with the code, status and total (never the contact).

Answers 201 (new) or 200 (retry) with the booking view and `token`.

**Who may submit.** Until `NUXT_PUBLIC_BOOKING_OPEN=true` only a signed-in sys-admin (System → Payments, card 6); everyone else gets 403 "Booking opens in …". Rate limit: 20 a minute per address.

- **The rules it was made under (#661, D275):** `booking.rules` keeps System → Planner's `planner_day`, `near_you` and `airport_pickup` at submit; the trip card and the live day lay out with them (`layoutRulesOf()`), so a booked day never moves when a setting does. Null on bookings made before: the defaults.

## Reading a booking: `GET /api/bookings/:code?token=…`

The token is `<expiry>.<HMAC>` from `bookingToken()` (`bookingLink.ts`), keyed by a value derived from `NUXT_BETTER_AUTH_SECRET`, valid until 60 days after the trip (after the due day on credit, in the links that ask for payment: `linkDay()`, D289) and at least 14 from now, by default (`linkKeep()`, System → Guests and data, #664). A bad code and a bad token both answer 404. The view (`bookingView()`) has status, amounts, terms and lines, and no contact details, net rates or partner contacts. The page polls this after checkout; it never changes anything.

## Holds and the sweep

- `hold.status`: `active` → `converted` (paid, #37), `released` (cancelled) or `expired`.
- `slot.held` counts holds still marked `active`; it exists so `syncSlots` never deletes a slot someone holds. Correctness doesn't depend on it.
- The `bookings.holds` pg-boss job runs every minute (`holdSweep.ts`): marks run-out holds `expired`, gives the count back to `slot.held`, and moves `awaiting_payment` bookings past their deadline to `expired` (audited).
- `syncSlots` closes, rather than deletes, any slot a hold names (the foreign key is `ON DELETE RESTRICT`).

## Rooms that share a space (#274, D314)

A stay can be part of another (`product.part_of_product_id`). `layers/booking/shared/utils/staySpace.ts` holds the rules, pure (`takenOn()`: its own sales, the whole's, and the most any one part has sold); `layers/booking/server/utils/staySpace.ts` is the only code that reads or takes them:

- `readStaySpace(db, ids, from, to, ignore)`: rooms booked and held on each night for the stays named and their kin, summed over every slot of the night (a changed check-in time leaves the old slot holding its bookings). `ignore` leaves out a booking being moved, or a shared plan's own booking. Quotes (`planDay()`), `GET /api/stays`, suggestions and `/api/v1/availability` pass it to the engine as `QuoteStop.taken`.
- `lockSlotsAndKin(tx, slotIds)`: an advisory lock per shared space and night, then the slots in id order. Everything that takes places calls it first: submit, `takePlaces()`, `movePlaces()`, `holdChange()` and `applyChange()`. Locking slot rows alone isn't enough: the other room's slot may not be made yet.
- `placesFit()` checks needs one after another, so two in one booking can't both take the last of a shared space; `allocate()` does the same for submit and moves.
- `takeQuotedNights()`: a quote holds nothing, so `takePlaces()` books its stays' nights when it's paid or confirmed on credit, counted even if the night is sold or closed while the quote stands. A quote that ran out and is then paid needs the nights still free, or it's refunded like any late payment.
- **Tests:** `tests/unit/booking/stay-space.test.ts`, `scripts/room-inventory-check.mjs` (smoke, six bookings at the same moment on six nights).

## Places left on a departure (#734, D332)

`readSlots(db, { ids } | { productIds, from, to }, ignore)` in `layers/booking/server/utils/staySpace.ts` is the only read of a slot's capacity, sold and held places. Submit and a moved booking call it on the rows they have locked. `readDepartures()` calls it by product and date for everyone else and gives the engine `QuoteStop.free`: `planDay()`, `/api/stays` (things to do), `/api/v1/availability` and the product page (`soldOutDays()` in `slots.ts`). A slot not made yet has no row and counts its schedule's places, as booking does when it makes it.

- `holdNeeds()` looks for the guest's `times` among every departure of the day, full ones included, so a departure that sold out is refused, never swapped.
- A submit whose only trouble is full departures answers the same 409 as losing the race: "Part of your day just filled up", `{ data: { full: [slugs] } }`.
- **Tests:** `tests/unit/catalogue/departures.test.ts` (the quote and `allocate()` agree on 500 random days), `scripts/booking-check.mjs`.

## Ratings after the trip (#742, D334, D335)

`trip_rating`: one row a booking and product. `layers/booking/shared/utils/ratings.ts` has the rules, pure (`ratingWindow()`, `ratingSummary()`, `wordsStateAfter()`); `layers/booking/server/utils/ratings.ts` the database side.

| Route | Who | What |
| --- | --- | --- |
| `GET /api/bookings/:code/ratings?token=` | the booking's link | Whether the trip can be rated now, its stops and what it gave them |
| `POST /api/bookings/:code/ratings` | the booking's link | 1 to 5 stars and words for each stop; again replaces them. 409 outside the days, 400 for a stop that wasn't on the trip |
| `GET /api/host/:slug/ratings` | the host's members | Every rating, words to read first, and each product's average and count |
| `POST /api/host/:slug/ratings/:id` | owners and admins; `leave_out` and `count` sys-admins with two-step sign-in | `show`, `private` (with a reason), `leave_out`, `count`. `wordsAt` names the words that were read; 409 when they have changed |

- `productRating()` is what `/api/experiences/:slug` answers as `rating`: null under `minRatings`. The page and `experienceLd()` read that one value, so they can't differ (D96).
- Words go through `scrubContact()` before they are kept. Forgetting a guest, and the monthly clear-out, empty them (`FORGET_WORDS`).
- **Tests:** `tests/unit/booking/ratings.test.ts`, `scripts/ratings-check.mjs`.

## Statuses

The TRD's states. At submit a booking is `awaiting_payment` or `requested`; lines are `held` (instant, space kept), `requested` (the partner confirms) or `to_price` (quote path).

## Data protection

Contact details are on `booking` only. RLS: the host's members read bookings, lines and holds; the supplying partner reads its own lines, which carry no contact. Only the server writes. Nothing personal is logged.

## Tests

- Unit: `tests/unit/booking/holds.test.ts` (what each stop holds, allocation, statuses, codes).
- Smoke: `scripts/booking-check.mjs` (#42): 50 parallel one-place submits on a 10-place departure give exactly 10 bookings; a double submit makes one; the same key with a different trip is refused; an expired hold frees its place at once; a two-night stay on a one-room flat goes to one of two parallel submits; the token guards the booking page; the sweep expires an unpaid booking. `scripts/rls-cross-tenant.mjs` covers the three tables.

## Payers, payments and refunds (#104, D70)

| Table | Holds |
| --- | --- |
| `booking_payer` | Number (1 = organiser, made at submit), share in pesewas (null = whatever the booking still needs), contact for payers other than the organiser (the organiser's is on `booking`) |
| `payment` | One Paystack charge attempt: payer, purpose (`deposit`, `balance`, `full`, `share`), attempt, reference, amount, status (`initialized`, `success`, `failed`, `abandoned`, `mismatch`), Paystack transaction id, checkout link |
| `payment_refund` | One refund of one payment: amount, reason (`admin`, `late_payment`, `partner_declined`, `cancelled`, `overpaid`), status (`pending`, `processed`, `failed`), Paystack refund id |

- **References** (`paymentReference()`, `parseReference()` in `layers/booking/shared/utils/payments.ts`): `SNCH-7KQ2MD-1` for the organiser's first attempt, `SNCH-7KQ2MD-P3-2` for payer 3's second. Anything else (`TEST-…` from the console) isn't a booking payment.
- **Money** (`bookingMoney()`, `paymentNet()`): paid = successful payments; refunded = processed refunds; a payment's refundable amount also subtracts its pending refunds. The booking view shows `paidPesewas`, `refundedPesewas`, `refundPendingPesewas`, `netPesewas` and the payments (reference, purpose, amount, status, refunded; no payer contact).
- **What to charge** (`nextCharge()`): deposit, or the full total when the deposit is the total (D57), then the balance; with a share, what's left of it. Checkout (#36) uses it. Refunds don't reopen a charge, except a payment refunded in full as `late_payment` (a weather change's payment that bought nothing), which counts as nothing, like one held for a person to refund (D268, D279, #655); callers pass the booking's refunds.
- **Refunds** (`refundPayment()`, `layers/booking/server/utils/refundPayment.ts`): locks the payment row, checks the amount against what's left of that payment, writes the refund `pending`, then asks Paystack (a full refund without an amount, a partial one with it). If Paystack refuses, the row is marked `failed`. Paystack's refund events settle it (#37).
- **No clear answer (#752, D318):** `createRefund()` throws `RefundUnclear` when Paystack may have taken the refund (no answer in 30 seconds, 408, 5xx, unreadable); any other error means nothing went out. `sendRefund()` then leaves the row `pending`, audits `payment.refund_unclear` and raises `refund_unsent:<refund id>`, the payment sweep's own key, so the two raise one item. **Whoever catches an error from `sendRefund()` or `refundPayment()` checks for `RefundUnclear` first**: never "refused", never owed or held again (`tests/unit/payments/refund-unclear.test.ts` fails a file that doesn't). `cancelBooking()`, `sendChangeRefund()` and `refundChangePayment()` list it in `refundsUnclear`; `answerLine()` counts it for staff. `settleRefund()` raises `refund_failed_unclear:<Paystack id, or the refund's>` when Paystack says a refund it can't place failed on such a payment. Checked by `scripts/refund-lost-check.mjs`, and in `weather-change-check`, `weather-shares-check`, `split-check` and `in-stay-check` with the stand-in's `refundLost`.
- RLS: the host's members read all three; the partner sees none. `scripts/rls-cross-tenant.mjs` checks them.

## Split payment (#101, D177, D178, D179)

A booking made from a shared plan (`booking.group_plan_id`, D160) can be paid by each person's own share. Files: `layers/booking/shared/utils/split.ts` (pure: `equalShares()`, `choicesShares()`, `customShares()`, `splitDeadline()`, `coverShare()`, `dropShare()`, `paidTowardShares()`, `overpaidBy()`, `refundByPayer()`; tests `tests/unit/booking/split.test.ts`), `layers/booking/server/utils/splitPayment.ts` (`planSplit()`/`previewSplit()`/`startSplit()`, `changeShare()`, `dropOnLeave()`, `splitView()`, `refundEndedSplits()`), and the group's routes `POST /api/groups/:code/split` and `POST /api/groups/:code/pay` (`docs/code/44-groups.md`).

- **Booking:** `POST /api/bookings` with `group` and the member's `x-group-member` token: an organiser only (403), the trip taken from `group_plan.plan` (the list's counts, D176), one live booking a group (locked on the plan's row, 409). Payer 1 gets `group_member_id`.
- **Splitting:** only `awaiting_payment`, inside its hold, with no `payment` row yet, not split before; `start` carries the previewed shares (`expect`) and is 409 if they've changed. Sets `booking.split` and moves `hold_expires_at` and the active holds' `expires_at` to the deadline (24 hours, or 12 hours before the trip's first day; under an hour left: 409). Payers 2… get first name, phone, share and `group_member_id`. Audited `booking.split` (method, count, deadline; no names).
- **Paying:** `startCheckout()` refuses a payer who isn't `due`, and charges what's left of their share; references `<code>-P<n>-<attempt>`. `settleCharge()` counts each payer up to their share (`paidTowardShares()`), keeps the booking `awaiting_payment` with its holds until the total is in (`outcomeOfCharge(…, { split })`), then takes the places and confirms; past `hold_expires_at` (read inside the lock) a split booking is treated as ended even before the sweep. `refundIfOwed()` refunds what a split payer paid beyond their share (`overpaidBy()`), in part when that is less than the payment, and any share for an ended split booking.
- **Covering and dropping out:** `booking_payer.status` `due | covered | dropped`; a covered or dropped payer's `share_pesewas` is what they had paid (null for nothing), so later money from them is extra. A dropped share goes to those still owing, never to someone paid in full (else the booker). Shares always add up to the total.
- **The deadline:** the hold sweep (`plugins/holds.ts`) expires the booking as any hold, then `refundEndedSplits()` refunds every payment in full (`reason: cancelled`), raising each in `money_attention` (`payment_refunded`, or `refund_not_started` if Paystack refuses or gives no clear answer). A payment with a failed refund is skipped from then on: Josh checks Paystack before anything is sent again.
- **Cancelling:** `splitRefund()` shares the refund over the payers in proportion (`refundByPayer()`), then each payer's payments newest first.
- **Settings (#548, D191):** `layers/booking/server/utils/splitSettings.ts` reads the `groups.split` platform setting (a minute's cache) through `splitSettingsFrom()`; `GET` and `PUT /api/admin/split-settings` (sys-admins; `PUT` needs two-step sign-in, checks `checkSplitSettings()` and is audited `split.settings.update`); the page is System → Groups and split payment (`layers/booking/app/pages/admin/[tenant_slug]/system/split-payment.vue`). `planSplit()` takes the deadline and smallest share from it, and `submitBooking()` holds a group booking for `chooseMinutes`.
- **By deposit (#548, D192):** `theme.split_pays` (null or `full` = all at once, `deposit`), copied into `booking.policy.splitPays` at submit. `splitDue()` says what each payer owes now (their deposit part, `depositParts()`, while `inDepositPhase()`, else the rest of their share) and whether the booking is ready to confirm; `splitDueNow()` gives one payer's, which `chargeNow()` charges (checkout and gift cards) and `bookingView()` sends as `splitDuePesewas` for the booker, payer 1, so the booking page's Pay (`guestPayAmount()`) and Next up ask for the same amount, or say "You've paid your part" when it is 0 (#600); `settleCharge()` confirms on it (`outcomeOfCharge(…, { splitReady })`), and `changeShare()` allows covering after the deposit.
- **What counts as paid (#690, D283):** `splitDue()`, `splitProgress()`, `paidTowardShares()`, `coverShare()` and `dropShare()` take the booking's refunds and start from `ownedAmounts()` (`payments.ts`): each payment less what went back as `late_payment` or `overpaid`, nothing for one held (D268). `splitPaidInFull()` decides `paid` when the last partner answers. New code that adds up a split booking's payments uses these, never the raw rows.
- **Fixed rules (D193):** `tests/unit/booking/split-rules.test.ts` tries the money rules over 400 random groups paid all at once and 400 paid by deposit (parts add up to the deposit whatever the payer order, no charge under the smallest share, `ready` exactly when what's needed is in, overpayment, refunds in proportion); `scripts/split-check.mjs` covers the deadline refund. `paysWhenSplit()` falls back to all at once when the balance date isn't after the deadline; `askNow()` keeps every charge at or above the smallest share.
- **Quotes (#534, D221, D222):** `planSplit()` refuses `requested` ("once the quote comes") and splits `quoted` until `quote_valid_until`, with `splitDeadline(…, quoteUntil)` capping the deadline at the end of the quote's last day. A split quote stays `quoted` with `hold_expires_at` as its deadline (no holds): `outcomeOfCharge()` keeps it `quoted` until ready, `settleCharge()` treats it as collecting, `startCheckout()` refuses it after the deadline, the hold sweep expires it at the deadline and `refundEndedSplits()` refunds it. `sendQuote()` and `planMove()` refuse a split quote (409), and `moveBooking()` again under its lock; `payWithGiftCard()` refuses one past its deadline as checkout does. `splitView()` adds `quoteValidUntil`; `bookingView()` adds `splitDueBy` (the booking page's pay-by day for a split quote).
- **Team budgets (#103, D219, D220):** `allowanceShares()` and `allowanceOf()` in `split.ts` (tests `tests/unit/booking/team-budget.test.ts`); `planAllowance()` in `splitPayment.ts` for method `allowance`: the plan's `budget`, every member on the list with a number as a candidate, payers only those with something to pay, always `pays: 'full'`. Stored as `split = 'custom'` with `booking.team_budget`; `splitView()` answers `split: 'allowance'` and `teamBudget`. `allowanceShares()` also gives `allowancesPesewas` (each part up to the allowance, unnamed places up to it each), kept on `team_budget`; the receipt's `team` (`teamOf()` in `receipts.ts`) words the company's receipt, the allowances apart from what goes beyond them, and each person's (`teamText()`). A team member can't drop their own share (`split.post.ts`, 409).
- **Reminders (#102, D218):** `layers/booking/shared/utils/splitReminders.ts` (pure: `roundDue()` start, last, balance7, balance1; `nudgeAllowed()`, `nextNudge()`, `splitReminderMessage()`; tests `tests/unit/booking/split-reminders.test.ts`) and `layers/booking/server/utils/splitReminders.ts`: `remindSplitPayers()` every five minutes (`plugins/splitReminders.ts`, queue `booking.split_reminders`), `nudgePayers()` for an organiser's Remind, `lastReminded()`. Each through `notifyGuest()` (kind `split_reminder`) with `payer_reminder` as the ledger (one row per payer, round and channel; RLS: the host's members read). A refused channel is retried for six hours, then counts as done; a round not configured counts as done at once. `lastReminded()` gives organisers each payer's last reminder and who no channel can reach (`unreachable`). An organiser's Remind after a deposit split is confirmed asks for the rest by the balance date.
- **Checks:** `scripts/split-check.mjs` in the smoke test: organisers only, the server's plan, one booking at a time, the three methods, payer references, waiting for every share, a notice twice, an abandoned checkout then a new attempt, a second payment refunded, the last share confirming, receipts, shares changed since the preview, dropping out and leaving (never onto someone paid in full), a share that rose paid twice (the extra back in part), covering, the last share after the deadline, the deadline refunding everyone, a refused refund never resent, cancelling 10 days out refunding each payer in proportion, no payer's details in notices or the log.

## Paystack notices and settling a payment (#37, D71)

1. `POST /api/payments/webhooks/paystack` checks the signature, keeps the notice's ids, references, amounts and statuses (`noticeData()` in `layers/booking/shared/utils/settle.ts`) in `payment_event` (unique `event_key` = event name and Paystack's data id), answers 200 and queues the `payments.event` job (`paymentJobs.ts`). A repeat is stored once and answered `{ received: true, duplicate: true }`.
2. The job (`processPaymentEvent()` in `settleCharge.ts`) marks the notice `processed`, `ignored` (not a booking's payment, such as a console `TEST-…` charge or a refund we didn't ask for) or, after 8 retries with backoff, `failed` (the five-minute `payments.event-sweep` marks it and queues notices that never reached the queue). The last error is kept in `note`.
3. **`charge.success`** (`settleCharge()`): Paystack's verify must say success with the notice's amount and currency; then, under a lock on the booking and the payment, our payment row must match too, or the payment is marked `mismatch` and nothing else changes. The payment becomes `success` with Paystack's id, channel and time, and `outcomeOfCharge()` decides the booking:
   - **Awaiting payment, or a late payment:** the holds become booked places (`takePlaces()`, under `lockSlotsAndKin()`). A live hold always has its place, whatever a paid quote has taken since (#274); a run-out one needs the space free again, not counting the booking's own holds, all or nothing. If the places are there: lines `held` → `accepted`, and the booking goes to `awaiting_partner` (a line still needs the partner), `confirmed`, or on to `paid` when the whole total is in. If not: the holds are let go, the booking is `expired`, and the payment is refunded in full (`late_payment`).
   - **Confirmed or balance due:** `paid` once the total is in.
   - **Paid or completed:** a second payment for the same thing is refunded in full (`overpaid`). **Cancelled or refunded:** refunded (`cancelled`).
   - Each step is an audit row (`booking.confirmed`, `booking.paid`, …) with the code and reference.
   - Refunds start after the transaction commits; if Paystack refuses, the retry starts them again (`refundIfOwed()` sees a payment the booking can't keep that has no refund yet). With no clear answer nothing is retried: the notice is processed and its note says so (#752).
4. **`refund.processed` / `refund.failed`** (`settleRefund()`): the refund it is about becomes `processed` or `failed`; an expired or cancelled booking with nothing left is `refunded`. Found by Paystack's id, by our own reference (`payment_refund.id`, which `sendRefund()` puts on each refund), or, as the documented notice has neither (#777, D341), by its payment and amount (`matchRefund()` in `shared/utils/refundNotice.ts`; `settleRefundRow({ onlyPending })` so two at once never settle one row). Not sure which: raised as `refund_unmatched:<refund id>:<status>:<why>`, nothing settled. A notice keeps the refund it settled (`data.refundId`), so a job that stopped halfway finishes the same one. The note says how it was found.
5. Transfer notices are kept for the payout list (slice 4).

Locks: submit locks slots; settling locks the booking, then the payment, then slots; a refund locks the booking, then the payment (`refundPayment()`), and a cancellation or a partner's no the booking, slots, then payments; the hold sweep updates holds, slots, then bookings. A rare clash between the sweep and a payment on the same booking is a Postgres deadlock that aborts one: the job retries and the sweep runs again next minute.

**Tests.** `tests/unit/booking/settle.test.ts` (the outcomes, what a notice keeps). `scripts/payment-check.mjs` runs a stand-in Paystack on port 4010 (`NUXT_PAYSTACK_API_BASE`, used only with a test key and a localhost address, `paystackBase()`) and checks: the deposit confirms and books the places; a repeat is stored and applied once; the balance makes it paid; a second payment goes back; a late payment confirms when its places are free and is refunded when they're gone, then `refund.processed` makes it refunded; paying in full goes on to paid; a wrong amount applies nothing; bad signatures are refused; no customer details are stored.

## Guest checkout (#36, D72)

`POST /api/bookings/:code/pay` with `{ token, payer?, returnTo? }` (`startCheckout()`, `layers/booking/server/utils/startCheckout.ts`):

1. Token and code checked (404 for either). Rate limit 20 a minute per address.
2. In one transaction, with the booking row locked: `awaiting_payment` must be inside `hold_expires_at` (409 "Your places were let go…"); `confirmed` and `balance_due` pay the balance; `requested` waits for a quote (409); anything else has nothing to pay (409).
3. `nextCharge()` gives the amount and purpose for the payer (1 = the organiser). An open attempt (`initialized`, same amount and purpose, under 30 minutes old, with a checkout link) is returned as it is (`reused: true`).
4. Otherwise a `payment` row is written (`nextAttempt()`, `paymentReference()`), Paystack's initialise is called with that amount, the reference, mobile money and card, the receipt email (`receiptEmail()`) and `callback_url` = site address + `returnTo` (a path only, `isSafeReturn()`; default `/booking/<code>?token=…`), and the checkout link is saved. If Paystack refuses, the transaction rolls back and the answer is 502 with Paystack's message.

Answer: `{ reference, authorizationUrl, amountPesewas, purpose, reused }`.

**Coming back.** The page polls `GET /api/bookings/:code?token=…&check=1`. With `check=1` the server queues `payments.verify` for the latest open payment (at most every 20 s a reference, `queueVerify()`): Paystack's verify, then `settleCharge()` on success, `failed` on a failed charge, nothing for `abandoned` or `pending` (the guest may still be paying). The notice (#37) does the same if it arrives first; whichever is second finds the payment already applied.

**Tests.** `tests/unit/booking/payments.test.ts` (receipt email, return paths). `scripts/payment-check.mjs`: a wrong token is 404; the deposit is charged whatever the request says; an outside return address is ignored; a phone-only guest's receipt goes to the tagged contact address; a second tap and two taps at once reopen one checkout; the server's own check confirms the booking before any notice, and the late notice changes nothing; then the balance is charged as attempt 2; a run-out hold, a paid booking and a request waiting for a quote are refused.

## Guest screens (#311)

Drawn on the design canvas ("Book and pay, your booking, the trip card") before code (D33).

- **Book, in the planner.** The dock's **Book** button (**Ask to book** when a stop still needs a price, or the host prices the day first: a group above its own size, 10 by default) shows once booking opens (`NUXT_PUBLIC_BOOKING_OPEN`), and before that to a signed-in sys-admin: the planner asks `/api/auth/get-session` on mount only while booking is closed. It needs a quote that is bookable (no stop closed or full). It opens `BookSheet` (`layers/booking/app/components/BookSheet.vue`), loaded only on tap (`LazyBookSheet`), so the planner's first load doesn't grow.
- **The sheet:** the day (each stop at its laid-out time, the partner, the day of a trip), the total, what's paid now and the rest with its date, all from the quote; then name, phone (WhatsApp) or email, and the terms to agree to, from the quote's policy (`policy.cancellation`, else `termsLine()` from the refund tiers). `contactProblem()` checks the contact the way the server will.
- **Submit:** the planner's own quote request (`planRequest()`, the same body as the quote), the departures picked where a stop runs more than once a day (`times`, from the laid-out start), `acceptTerms` with the `termsVersion` the sheet showed (#439, D133: another version than the server's is refused with 409 and "Reload the page", and the booking stores `terms_version` with `terms_accepted_at`), `expectedTotalPesewas` and an `idempotencyKey`. The key is kept in `localStorage` (`senchi:booking-key`) with a signature of what was submitted (`submissionSig()`, `keyFor()`): a retry, a second tap or a reload sends the same key and gets the same booking; a changed trip or contact gets a new one.
- **Then:** `priceChanged` shows "The price changed" with the new total and **Pay** or **Back to my day**. `awaiting_payment` goes straight to `POST /api/bookings/:code/pay` and Paystack. Anything else (a request waiting for a price) goes to the booking page. A 409 says part of the day filled up or closed; no answer at all says nothing was booked and **Try again** resends the same key.
- **The booking page,** `/booking/<code>?token=…` (`layers/booking/app/pages/booking/[code].vue`), where Paystack sends the guest back: server-rendered from `GET /api/bookings/:code`, in the occasion's look, `noindex` and `no-referrer`. It says where the booking stands in words (`statusWords()`), counts down a hold (`holdLeft()`), shows "Checking your payment…" while an attempt is open, and lists the stops with their line status, the total, what's paid and refunded, and what's left with its date. **Pay** (or **Pay the balance**) asks the server for a checkout. While money or a partner can still move it (`WATCHED`), it asks again with `check=1`: every 4 seconds for two minutes, then every 20. It shows no contact details. `senchi:last-booking` keeps the code and link on the phone. A `quoted` booking (#39) is payable too (`PAYABLE`, `FIRST_PAYMENT`): the page shows the host's note and "Pay GH₵… by <quoteValidUntil> to book it", and Pay asks for the deposit.
- **Offer code (#384, D112):** under the sheet's total, **Have an offer code?** opens a form of its own (`#offer-code`). **Apply** posts the planner's request plus `code` to `/api/plan/quote`; an applied `promo` replaces the sheet's quote (`q`), so "Your day" (or "Your trip") is `pricedTotalPesewas`, the code row is `promo.discountPesewas`, and the total, deposit and button follow. A refusal leaves the quote and shows `promo.message`. The code is kept in `sessionStorage` (`senchi:offer-code`, with its occasion) for the tab, priced again when the sheet opens (Book is disabled while `codeBusy`), and cleared once a booking is made. Submit adds `code`; a 409 whose `data.promo` is set re-quotes without it (falling back to the planner's quote) and shows the server's message. `answer.promo` with `applied: false` makes "The price changed" say the code can't be used now. A `role="status"` line stays in the sheet and says when the code goes on or off; focus moves to Remove after Apply and back to **Have an offer code?** after Remove.
- **A day the host prices takes no code (#408):** `planDay()` applies a code only when `startingStatus()` would hold places; otherwise `promo` is `applied: false` with `HOST_PRICES_CODE`, and `POST /api/plan/quote` passes `promo.message` for a good code too. Checked by `scripts/promo-check.mjs` (a group of 11).
- **A booking from a shared plan (#134, D180):** the planner opened with `?g=<code>` passes the code to the Book sheet (`group`), which sends it as `group`; `submitBooking()` takes it out of the trip before pricing and hashing, and keeps the plan's id in `booking.group_plan_id`; whether the booking is a surprise is read from the plan when it is shown or told (D180). Nothing else is read from the plan.
- **Where the guest came from (D112):** the guest layout calls `rememberCameFrom()` (`layers/booking/app/composables/useCameFrom.ts`) in its setup, on the client, so the address is read before the planner clears its query. `nextCameFrom()` and `cameFromTags()` (`layers/booking/shared/utils/cameFrom.ts`) keep the first tagged link for 30 days under `senchi:came-from`; the sheet sends `cameFromNow()` as `attribution`, outside `submissionSig()`.
- **The booking page** shows "Your day" (or "Your trip") as `totalPesewas + discountPesewas`, "Code <promoCode>" and the total when `discountPesewas` is above 0.
- **Checks:** `tests/unit/booking/guest-booking.test.ts`, `tests/unit/booking/came-from.test.ts`; smoke submits as the sys-admin and opens the page with its link (no contact in the HTML) and with a wrong one (404); `scripts/flow-check.mjs` "offer code" walks the sheet in a browser: a wrong code, a code applied, closed and opened again, the booking with its code and tags from the first page, the booking page's lines, a 409 between Apply and Book, and a code switched off before Book.

## Trip card and Plan it with your group (#287, D66, D74)

- **Link:** `tripToken(code, id)` in `layers/booking/server/utils/tripLink.ts`, `<code>.<22-character HMAC>`, keyed for the trip card only. `GET /api/bookings/:code/trip?token=` (the booking's own token) answers `{ path }` for a booked trip (`TRIP_STATUSES`), 409 before that, 404 for a wrong code or token.
- **Card data:** `GET /api/trips/:token`: the booking's lines (not cancelled or declined) laid out with `layoutDay()` (a booked departure is pinned), `tripStops()` with each published product's meeting point, the theme's tokens, `content.share` (title, invite, cover) or its tagline, and the cover (share.cover, else the first stop's first photo). 404 for anything wrong, unbooked, or 60 days past.
- **Page:** `/t/<token>` (`layers/booking/app/pages/t/[token].vue`): server-rendered, the occasion's look, the cover as hero and `og:image`, `meetPoint()` (pick-up time with a transfer, else 15 minutes before the first stop at its meeting point), Directions (`mapsLink()`), Add to my calendar (`buildIcs()`, an hour a stop, 15 minutes for a pick-up), the day by date, and Plan your own. `noindex`, `no-referrer`.
- **Button:** `PlanWithGroup.vue` on the booking page once booked. On tap it asks for the card's link and data, writes `shareText()` (title, date, first stops with times, where to meet, the link with `utm_source=whatsapp&utm_campaign=group-plan`), fetches the cover, and calls `navigator.share({ files, text })` where `canShare` allows a file; otherwise it opens `wa.me/?text=`. Under it: "In WhatsApp, tap + then Event to turn it into an invite."
- **Checks:** `tests/unit/booking/trip-card.test.ts`; smoke checks the link is refused before booking and without the right token, and the card is 404 with a wrong signature.

## Cancellation terms and the seller (#273, D62, D75)

- `layers/catalogue/shared/utils/cancellation.ts`: `ownTerms()` (a partner's steps as guest tiers), `refundPercent()`, `daysBefore()`, `cancellationRefund()` (kept per line by its terms, refund = paid − kept), `termsLine()` (moved here from `guestBooking.ts`), `LAUNCH_TERMS` (D9, as built). The launch terms now are System → Themes' `rules.launch-terms` (#659, D272): submit copies them onto `booking.launch_terms`, and `planCancel()` and `droppedRefund()` fall back to the booking's own, then to `LAUNCH_TERMS` for a booking made before. Tests: `tests/unit/catalogue/cancellation.test.ts`.
- Where they show: `GET /api/experiences/:slug` gives `ownTerms`; the product page's **Cancelling** line. `planDay()` gives each product `ownTerms`, and `POST /api/plan/quote` answers `ownTerms: [{ product, label, refundTiers }]` beside `policy.refundTiers` and `policy.cancellation`; the planner's booking note and `BookSheet` list them.
- Entered on the product's catalogue page (`partnerCancellation` in `PATCH /api/host/:slug/products/:id`: 1 to 6 steps, distinct days, a 0-day step; stored sorted).
- The seller is `runtimeConfig.public.sellerName` (`NUXT_PUBLIC_SELLER_NAME`). There is no default in code (D141): unset, it is empty, and a test fails any seller name written into a file.
- On the booking and in refunds: see Cancelling (#323, D84).

## Asked stops and partner answers (#38, D80)

- **Asked.** `booking_line.asked` is true for an on-request stop, or an instant stop past its product's `daily_instant_allotment` (`staysInstant()`, `layers/booking/shared/utils/partner.ts`). Submit counts the day's instant places (`soldInstant()`: live holds and converted holds on lines nobody was asked about) under the slot locks, so two submits can't both slip under the allotment. 0 = no limit; stays never use it. Asked lines are `requested` and still hold their places.
- **The clock.** When a payment moves a booking to `awaiting_partner` (`settleCharge()`), each asked line gets `partner_due_at = partnerDeadline(now, window)`, the window being the host's (`rulesNow(PARTNER_ANSWER_RULES, hostId)`: its own from Settings → Booking rules, else System → Bookings', #658, D271), with the partner's own hours in place of the host's when its agreement has them (`startPartnerClocks()`, `partnership.answer_hours`, #677, D280): by default 4 hours if they end by 20:00 Accra time, otherwise 10:00 next morning (an ask before 07:00, that morning's 10:00). Stored, so an ask keeps its window. Putting a booking on credit starts the same clock (`credit.ts`).
- **Answers** (`answerLine()`, `layers/booking/server/utils/partnerAnswers.ts`), under a lock on the booking: only a `requested` line on an `awaiting_payment` or `awaiting_partner` booking (409 otherwise).
  - accept → line `accepted`; on an `awaiting_partner` booking with no asked line left → `confirmed`, and `paid` if the whole total is in (both audited).
  - decline / timeout → line `declined` (`decline_reason` partner | timeout), other lines `cancelled`, places given back (`releasePlaces()`: active holds let go, booked places freed, holds `released`), booking `cancelled` with `cancel_reason` partner_declined | partner_timeout; every payment with something left is reserved for a full refund in the same transaction (`prepareRefund()`, #792, D343) and sent after the commit (`sendRefund()`), so a stop in between loses none. A refund that fails to start is audited `payment.refund_not_started`.
- **Route:** `POST /api/host/:slug/bookings/:code/lines/:product/answer` `{ answer: 'accept' | 'decline' }`, host owners and admins or a sys-admin; a sys-admin's decline needs two-step sign-in (D61). Another host gets 403 (their address) or 404 (yours); `scripts/api-cross-tenant.mjs` checks both.
- **Partners themselves (#64, D168):** `POST /api/partner/:slug/lines/:id/answer`, the supplying partner's owners and admins, once the booking is `awaiting_partner`; a no needs a reason and `confirm: true`, no two-step sign-in. See `code/43-partner-logins.md`.
- **Timeouts:** the `bookings.partner-timeouts` job runs every minute (`sweepPartnerTimeouts()`), only on `awaiting_partner` bookings. It first tells partners about new asks (`notifyPartnerAsks()`).
- **For the guest screens (#311):** the booking view now has `cancelReason`, `hostSlug` (staff tools only), and per line `asked`, `partnerDueAt` and `declineReason`.
- **Tests:** `tests/unit/booking/partner.test.ts` (the window, the allotment); `scripts/partner-check.mjs` (asked and held, the deadline, yes, no with places back and a full refund, timeout, yes before payment, paid in full, the allotment, answering once, the two-step rule).

## Quotes (#39, D81)

- **Requested.** `startingStatus()` gives `requested` when the occasion books by quote, a stop has no price, or `guests > quoteAboveGuests` (the day's host's own, else System → Bookings', 10 by default, #674: `planDay()` finds the host and answers `hostPrices` and the number; submit uses the same). No holds, no deadline.
- **Quote** (`sendQuote()`, `layers/booking/server/utils/sendQuote.ts`; `POST /api/host/:slug/bookings/:code/quote`, host owners and admins or a sys-admin): `{ lines: [{ product, amountPesewas }], validUntil, note? }`. Every stop on the booking priced, and only those (400 with `data.missing` / `data.extra`); total above 0; `validUntil` from today to the trip's day. Under a lock on the booking: lines get their amounts and `quoted`; the booking gets the total, `splitPayment()`'s deposit, balance and due date from its policy snapshot, `quote_valid_until`, `quote_note`, `quoted_at/by`, and status `quoted`. Allowed on `requested` and `quoted` (409 otherwise). Audited `booking.quoted` / `booking.requoted`.
- **Stops when quoting (#376, D144):** the quote body may also carry `add: [{ product, day? }]` (each once) and `remove: [product]`. `stopLines()` (`quoteStops.ts`) lays out added stops with `planDay()` and refuses any not published in the host's own catalogue; `changeStops()` (in `sendQuote.ts`, under the lock) refuses stops already on, not on, or every stop going. A stop taken off is never deleted (D88): its line becomes `cancelled`, no price, not asked; added back, it takes the same line again. `bookingView()` leaves cancelled lines out while the booking goes on. Audited `booking.stop_added` / `booking.stop_removed`.
- **Paying.** Checkout (#36) accepts `quoted` until `quote_valid_until` (409 "This quote ran out on …" after). The notice job treats `quoted` like `awaiting_payment` (its stays take their nights then, #274): quoted lines become `accepted`, the booking `confirmed`, then `paid`.
- **Expiry.** The minute hold sweep moves `quoted` bookings past `quote_valid_until` to `expired` (audited).
- **For the guest screens (#311):** the view has `quoteValidUntil` and `quoteNote`; a `quoted` booking shows the quote, its lines' amounts and "Pay GH₵… by <date>"; a `requested` one says a quote is coming. Submit can now answer `requested` for any occasion when the group is above the host's own size (10 by default, #674).
- **Tests:** `scripts/quote-check.mjs`.

## Moving a booking to another day (#377, D145)

- **Routes** (host owners and admins or a sys-admin): `GET /api/host/:slug/bookings/:code/move?date=&keepPrice=` previews, `POST …/move` `{ date, reason, keepPrice?, partnersAgreed? }` moves. Both run `planMove()` (`layers/booking/server/utils/moveBooking.ts`); the money is `moveMoney()` in `layers/booking/shared/utils/move.ts` (pure, `tests/unit/booking/move.test.ts`). No new total may fall below what's been paid, whatever the status: a quote part-paid by a gift card (D170) included (#569). Through the server a quote keeps its price anyway (`staffPriced()`), so this guards the rule itself.
- **Movable:** `requested`, `quoted`, `confirmed`, `balance_due`, `paid` (`cantMove()` words the rest); no line in a payout.
- **Price:** kept when staff priced it (`staffPriced()`: a request, a quote, or `quoted_at` set) or `keepPrice`; else `planDay()` on the new date, less the booking's `discount_pesewas` (floor 100). Booked totals below net paid are refused.
- **Part of the group (#829, D363):** submit keeps a stop's share on `booking_line.guests` (null for everyone, a flight, or a line from before migration 0115). `stopsOfLines()` sends it, and `priceStop()` (weather changes) takes it, so both price and count those few. **Anything new that prices a booked line again must pass it.**
- **Each line's own price (#834, #835, D364):** `planLines()` gives each line its quote line by id. A stay's line is priced for the nights it holds: one with an extra night (D261) is on two lines, each priced with its own `planDay()`; `inOrder()` puts them by day, since they share a `sort_order`. The new total is the lines' sum. `netAfterMove()` (`move.ts`) sets the partner's pay: the booked rate times the new rooms, or the partner's rates for the new nights when their kinds change, read from the old and new dates (`night_rates` is null on a company's card). The preview's `partnerPay` shows it, and `booking.date_changed` keeps it.
- **Places:** `movePlaces()` releases the booking's `converted` holds (slot `booked −`), makes the new days' slots from the stops' rules, locks old and new slots (`lockSlotsAndKin()`, #274), `allocate()`s as many as the new day's quote counts (`holdNeeds()`, by stop and flight, so held is what is priced; a kept price keeps the old number, #809, D348) at the same departure (refused, saying so, where the new day doesn't run it, D365), and inserts `converted` holds (slot `booked +`). A stay's nights go on whatever slot each night has. A line with no holds whose product now has a schedule takes places like a new booking's, but not a departure on a booking staff priced (#836). Not fitting throws before anything is written, naming the new number when it differs. A stay with too few rooms for the new number is refused by `planMove()`, unless the price is kept. The preview's `counts` lists stops whose number changes; the line's `unit_label` follows its `units`.
- **Saved** under the booking's lock, refused (409) if the booking changed since the preview: line dates (and engine prices), the booking's date, status, total, deposit, balance, due date and quote's last day. Audited `booking.date_changed`.
- **Tests:** `scripts/move-check.mjs` (smoke), `scripts/api-cross-tenant.mjs`.

## Sending the quote or the booking again (#378, D146)

- `POST /api/host/:slug/bookings/:code/messages` `{ kind }` (host owners and admins or a sys-admin) runs `sendBookingMessage()` (`layers/booking/server/utils/bookingMessages.ts`). The words are `bookingMessage()` / `bookingSms()` in `layers/booking/shared/utils/bookingMessage.ts` (pure, `tests/unit/booking/booking-message.test.ts`); `messageKindFor()` says which kind a status allows.
- Email through `resendInstance` (outbox), else `sendSms()` (outbox). Settings from `receiptSettings()` (503 when missing). A repeat of the kind within `RESEND_GAP_MINUTES` (2) is found in the audit log and refused (429). Audited `booking.message_sent` `{ kind, channel, result }`; a failure is audited, then 502.
- **Tests:** `scripts/message-check.mjs` (smoke, with the stand-in Arkesel), `scripts/api-cross-tenant.mjs`.

## Bookings by where they came from (#431)

- `GET /api/host/:slug/bookings` also takes `came` (`made`, `sent`, `ai`), `assistant` (a tag such as `chatgpt.com`) and `madeFrom`/`madeTo` (created days). Every row carries `came: { way, who } | null` from `aiWayOf()` (`layers/catalogue/shared/utils/aiTraffic.ts`), the one rule `aiBookings()` and so Home's card and System → AI and agents use (D113, D130). The agent's own name is never returned.
- With `came` or `assistant`, `listBookings()` scans the candidates (made by an agent, or with a source tag; at most 20,000, then `truncated: true` and a notice) with only what `aiWayOf()` reads, filters them in code since the rule isn't SQL, and reads the page's 25 rows in full by id. `back-office-check.mjs` checks the list's total equals the card's for the same day.

## Staff notes (#379, D147)

- Table `booking_note` (migration `0043_booking_notes.sql`): RLS on, members may read; same-organisation foreign key to the booking (cascade); body 1–1000 characters by a check.
- `POST /api/host/:slug/bookings/:code/notes` (any member of the host or a sys-admin): `noteProblem()` (`layers/booking/shared/utils/notes.ts`) refuses card and ID numbers; a forgotten guest's booking takes none (409). Not audited and never logged: the row is the record.
- `staffBooking()` merges notes into `history` as `{ action: 'note', by, note }` in time order; `bookingView()` (the guest's) never reads them. `forgetGuest` clears their words.
- **Tests:** `tests/unit/booking/notes.test.ts`, `scripts/back-office-check.mjs`, `scripts/api-cross-tenant.mjs`, `scripts/rls-cross-tenant.mjs`.

## The daily check with Paystack (#312, D82)

- **Job:** `payments.reconcile` at 02:13 Africa/Accra (`layers/booking/server/plugins/reconcile.ts`) runs `reconcileDay(yesterday())` (`layers/booking/server/utils/reconcile.ts`).
- **What it does:** `listTransactions(from, to)` (Paystack's transaction list, 100 a page, up to 50 pages; references, amounts and statuses only) for the day in GMT; our payments with those references or paid that day; `compareDay()` (`layers/booking/shared/utils/reconcile.ts`) sorts them: matched; `missed_notice` (paid at Paystack, open here: verified and applied with `settleCharge()`, counted as settled); `amount_mismatch`; `unknown_reference`; `paid_here_not_there`; `missing_at_paystack`; console tests counted as `other`.
- **Kept:** `payment_reconciliation`, one row per day (`day` unique; a re-run replaces it): status ok | problems | failed, counts, `problems` (reference, kind, our and Paystack's amount and status, a note), `error`. Platform table, RLS on, no policy. Problems and failures are audited (`payment.reconciliation_problems` / `_failed`).
- **Routes:** `GET /api/payments/reconciliations` (last 14) and `POST /api/payments/reconciliations` `{ day? }` (default yesterday, never a future day), sys-admin only. System → Payments card 7.
- **Tests:** `tests/unit/booking/reconcile.test.ts`; `scripts/reconcile-check.mjs` (every kind on one day, the missed notice confirming its booking, a re-run, a Paystack outage, signed-out refusals).

## Money that needs attention (#313, D83)

- **Raise:** `raiseAttention({ kind, key, bookingCode?, reference?, amountPesewas?, detail })` (`layers/booking/server/utils/attention.ts`) inserts into `money_attention` (`dedupe_key` unique, so the same key does nothing) and queues `money.attention`. It never throws: the money step already happened.
- **Raised by:** `refundIfOwed()` (`payment_refunded`, key `refund:<payment id>`), `settleCharge()` (`payment_mismatch`, `mismatch:<reference>`), `processPaymentEvent()` (`notice_mismatch:<event id>`), `sweepPaymentEvents()` (`notice_failed:<event id>`, `refund_unsent:<refund id>`; through `raiseUnsentBuyerRefunds()` `gift_refund_unclear:<entry id>`, and `finishCardRefund()` `gift_return:<refund id>`), `settleRefund()` on refund.failed (`refund_failed:<Paystack refund id>`, `refund_failed_unclear:…`) and on news that fits no one refund (`notice_mismatch`, `refund_unmatched:…`), `answerLine()` (`partner_declined:<code>` / `partner_timeout:<code>`, `refund_not_started:<payment id>`), `reconcileDay()` (`reconciliation_problem` per finding, `reconcile:<day>:<kind>:<reference>`; `reconciliation_failed`, `reconcile_failed:<day>`).
- **Tell:** the `money.attention` job (`notifyAttention()`) emails `NUXT_ATTENTION_EMAILS` or the super admins from `NUXT_APP_NOTIFY_EMAIL`, with `attentionMessage()` (`layers/booking/shared/utils/attention.ts`: title, code · reference · amount, what happened, what to do, the link). Without a Resend key: `notified_via = 'none'` with the reason; a refused send throws so the job retries (5 times, backing off). `alertTeam()` sends the same to `NUXT_ATTENTION_PHONES` first, once each (#715).
- **List:** `GET /api/payments/attention?status=open|all` and `POST /api/payments/attention/:id/resolve`, sys-admin only; System → Payments card 8.
- `money_attention` is a platform table: RLS on, no policy.
- **Tests:** `tests/unit/booking/attention.test.ts` (the message); `scripts/attention-check.mjs` (each kind raised by the real flow, once; not sent without email; the list, resolving, signed-out refusals, no guest details).

## Trip hub (#114)

The booking page (`layers/booking/app/pages/booking/[code].vue`) is the trip hub, at the same signed link; chosen on the canvas ("Chosen 6 Dec: the trip hub"): B on phones, C on laptops.

- **The pass:** the status in words and the code, the occasion (or Growth's title once booked), the countdown (`countdownWords()`: In 12 days, Tomorrow, Today), when, who, and what's left to pay (else the total).
- **Next up** (`nextUp()` in `guestBooking.ts`, unit-tested): checking a payment; held (pay to keep your places, with the hold's time) or let go; a quote (pay by its last day, with the host's note); a request (your host is pricing it); waiting for a partner (the 4-hour window); booked with money left (pay the rest by its date); all paid (meet at the trip card's meeting point, or the pick-up); the day itself; after the trip (plan another); cancelled, refunded or let go (plan it again). Its button is Pay, Directions or Plan.
- **Panels:** The day, Pay, Group, Help. On phones and tablets (under 1024 px) they're ARIA tabs (arrow keys, Home, End), one showing; on laptops the tabs hide and the page is two columns (the pass, Next up and The day; Pay, Group and Help).
  - **The day:** once booked, the trip card's data (`GET /api/bookings/:code/trip` then `GET /api/trips/:token`, fetched with the page) for each stop's time, meeting point and the meet time; before that, the booking's own lines. Each stop shows its line status. Directions and Add to my calendar (`tripEvents()` in `tripCard.ts`, shared with the trip card).
  - **Pay:** total, paid, refunded, left with its date, Pay (when Next up isn't already asking), and each successful payment with its purpose, reference, amount and date. Receipts as files are #41.
  - **Group:** the group size and Plan it with your group (#287) once booked. Names and shares are Phase 1 (D31).
  - **Help:** Ask a person on WhatsApp with the booking's address without its token, a line that updates come on WhatsApp once switched on (#43; no thread is shown until then), the terms with a link to `/terms`, and the seller.
- Polling, Pay and the hold countdown work as before; a status change also reloads the trip card's data.

## No signal and slow 3G (#52)

- **Pages from the phone:** the app's worker keeps the last copy of every guest page a guest opened (D50), so the trip hub and the trip card open with no signal. The Book sheet reaches the hub with a full page load so it's kept. `OfflineNote` says it's the last copy ("No signal. This is your trip as it was when you last opened this page; …") and, when the signal is back, the hub fetches the booking and the trip card's data at once and goes back to watching.
- **Book with no signal:** the sheet checks `navigator.onLine` before sending, says nothing was booked or paid, and **Try again** sends the same key (one booking, D69). Pay with no signal says so and changes nothing.
- **Before the script arrives** (about 4.6 s on slow 3G for the hub; its heading shows in under 1 s): tabs are links that show their panel with `:target`, and on mount the hub takes over the panel named in the address and clears it. Pay, Plan it with your group and Add to my calendar are disabled until then, so a tap is never silently lost.
- **Checks:** `scripts/offline-check.mjs`, already in the smoke test, signs in as the sys-admin and checks Book with no signal, Try again, the hub with no signal and back, and on slow 3G (400 ms, 400 kbit/s) the hub's heading under 3 s, Pay waiting, a tab tapped early opening its panel, and the tabs after. The trip card uses the same note and caching; it needs a paid booking, so it's checked by hand (test plan section J).

## Cancelling (#323, D84)

- **Own terms on lines:** `submitBooking()` copies `PlannedProduct.ownTerms` into `booking_line.refund_tiers` (migration 0030, with `booking.cancelled_at`; null = the policy). `bookingView()` gives `lines[].refundTiers`.
- **Sums:** `planCancel()` and `splitRefund()` in `layers/booking/shared/utils/cancel.ts` (pure): days before (Ghana date), whether terms apply (guest, and awaiting a partner, confirmed, balance due or paid), kept and refund from `cancellationRefund()` over the stops that stand (a `requested` stop keeps nothing), and the refund split over successful payments newest first. `CancelTermsMissing` when a policy on partners' own terms meets a stop with none. Tests: `tests/unit/booking/cancel.test.ts`.
- **Doing it:** `previewCancel()` and `cancelBooking()` in `layers/booking/server/utils/cancelBooking.ts`. Under locks on the booking and its payments: recompute, refuse an ended booking or a refund that differs from `expectRefundPesewas` (409), cancel the standing lines, `releasePlaces()`, set `cancelled`, `cancel_reason` and `cancelled_at`, and `prepareRefund()` each share (a pending row). After the commit `sendRefund()` each; a refusal raises `refund_not_started:<payment id>` (D83), no clear answer `refund_unsent:<refund id>` (D318). `refundPayment()` is now `prepareRefund()` + `sendRefund()`.
- **Safety nets:** `sweepPaymentEvents()` raises a pending refund with no Paystack id after 10 minutes (`refund_unsent:<refund id>`), never resends. One onto a gift card never went to Paystack, so it is finished instead (`finishCardRefund()`, D343). `refundIfOwed()` leaves alone a payment made before `cancelled_at`.
- **Routes:** `GET /api/host/:slug/bookings/:code/cancel?why=guest|full_refund` (host members, or a sys-admin; changes nothing) and `POST` with `{ why, expectRefundPesewas }` (host owners and admins, or a sys-admin, each with two-step sign-in). Both answer the plan with each payment's reference and share, never contact details; 404 for another host's booking.
- **Tests:** `scripts/cancel-check.mjs` (smoke step "Cancelling and own terms (#323)"): copied terms survive a product edit; the preview's sums (literal amounts) and order; signed out 401, a member 403, an owner or sys-admin without two-step sign-in 403; a stale refund 409; places back; refunds per payment; cancelled vs refunded after refund.processed; a stop waiting for its partner; a full refund; an unpaid booking. Cross-tenant: `scripts/api-cross-tenant.mjs`.

## Agent bookings (#119, D85)

- Through `/api/v1` (see `docs/code/31-public-api.md`): `POST /quotes`, `POST /bookings` with `Idempotency-Key` (`agentKey(agent, key)`), `GET /bookings/{code}?token=` with the status token.
- `submitBooking(body, { via: 'agent', agent })`: `terms_accepted_at` null and `agent_name` set (migration 0031; `booking_terms_check` allows null only for `created_via = 'agent'`).
- **Tokens:** `bookingToken()` opens the booking page and pays; `bookingStatusToken()` (`layers/booking/server/utils/bookingLink.ts`) only reads `GET /api/v1/bookings/{code}`. The agent gets the page link once, in the create answer, and the status token to keep.
- **Consent:** `POST /api/bookings/:code/pay` refuses a booking with no terms agreed unless the body has `acceptTerms: true` (409 `{ needsTerms: true }`) and the request's Origin is this site (403 otherwise); after `startCheckout()` succeeds it sets `terms_accepted_at` with `terms_version` and audits `booking.terms_accepted` with the version. The page sends the `termsVersion` it showed; another version is refused with 409 `{ needsTerms, termsChanged }` and "Reload the page" (#439, D133). `bookingView()` gives `termsAccepted`.
- **The booking page's tick (#358):** when `termsAccepted` is false, `TermsAgree.vue` sits above whichever Pay button shows (Next up, or the Pay panel): "I agree to the booking terms" with the booking's terms line, each stop with its own terms (`lines[].refundTiers`), a link to `/terms` and the seller. Pay without the tick moves focus to the box, with "Tick the box to agree to the booking terms." under it (its `aria-describedby`), and sends nothing; ticked, Pay sends `acceptTerms: true` with the token from the page itself. A 409 `needsTerms` (the page was older than the booking's state) shows the tick, not an error. The box is disabled until the page's script runs, like Pay, so an early tick on slow 3G isn't undone. The terms line is the policy's own words, `policy.cancellation` from `bookingView()` (the preset's `wording.cancellation`, the same words the Book sheet shows, #374), else `termsLine(refundTiers)` for a preset without them. Checked by `scripts/flow-check.mjs` ("the tick shows the Book sheet's own terms words"). Once paid, `termsAccepted` is true and the tick is gone.
- **Tests:** `scripts/agent-check.mjs`; mappers in `tests/unit/catalogue/api-v1.test.ts`; the booking page's tick in `scripts/flow-check.mjs` (an agent booking's link: tick shown, Pay without it sends nothing, ticked it pays and the terms are agreed; a server 409 brings the tick).

## Offer codes and where guests came from (#275, D100)

- **Codes:** `promo_code` (platform table, RLS on with no policy; migration 0032), loaded from `seeds/promo-codes.json` by `scripts/seed-catalogue.mjs`. `promoOutcome()` and `normaliseCode()` in `layers/catalogue/shared/utils/promo.ts` (pure); `checkPromo()` and `promoUses()` in `planQuote.ts`.
- **Pricing:** `planRequest.code` → `planDay()` → `quoteDay(…, { discountPesewas })`: `Quote.discountPesewas` comes off `totalPesewas`; deposit and balance are split from the discounted total. `planDay()` keeps at least 100 pesewas to pay. `POST /api/plan/quote` answers `promo`: `{ code, label, applied, discountPesewas, left }`, or `{ code, applied: false, reason, message }` (reasons: unknown, not_this_occasion, not_yet, ended, used_up, below_minimum).
- **Minimum spend (#445, D126):** `promo_code.min_spend` (jsonb, pesewas by theme slug, `{}` for none; migration 0039) from the seed's `minSpend`. `promoOutcome()` gives `minSpendPesewas` for the occasion; `planDay()` calls `promoAtTotal(promo, quote.totalPesewas)` on the total before the code, and below it the outcome is `below_minimum` with the amount, which `promoMessage(reason, minSpendPesewas)` words. Submit prices through `planDay()`, so it follows.
- **Submit:** `submitBooking()` drops the code for a quote-path day, locks the code's row inside the booking transaction, recounts its uses and stores `promo_code` and `discount_pesewas`; answers `promo` (applied, or the message why not). 409 `{ promo: 'used_up' }` when another booking took the last use in between. `booking.submitted` in the audit log names the code, discount and tags.
- **Attribution:** `layers/booking/shared/utils/attribution.ts`: `readAttribution(query)` for the guest screens (utm tags, or `?ref=<partner>`), `cleanAttribution()` on the server. The submit body's `attribution: { source, medium, campaign }`; stored as `booking.source`, `medium`, `campaign` (a check keeps them to `[a-z0-9._-]{0,60}`).
- **Booking view:** `promoCode`, `discountPesewas`, `source`, `medium`, `campaign`; the lines add up to `totalPesewas + discountPesewas`.
- **Cancelling:** `planCancel({ totalPesewas, discountPesewas })` scales each stop by total ÷ (total + discount) before the terms, for the guest's refund only. What a partner is owed for a late cancellation (#44 payouts) uses the unscaled lines.
- **Late payments:** `settleCharge()` checks an expired booking's code under a lock on its row (`promoStillFree()`) before taking its places back; with no use left it is a `late_payment` refund.
- **Uses:** `promoUses()` counts `awaiting_payment` only while `hold_expires_at > now()`.
- **Guest half:** #384 (the code box, reading the link tags, the discount line on the booking page).
- **Tests:** `tests/unit/catalogue/promo.test.ts`, `tests/unit/booking/attribution.test.ts`, `tests/unit/booking/cancel.test.ts`; smoke step "Offer codes and where guests came from (#275)": `scripts/promo-check.mjs` (including the minimum spend, #445).

## Receipts (#41, D101)

- **When:** `settleCharge()` queues `queueReceipt('payment', paymentId)` once the payment is applied (also on an 'already applied' retry); `settleRefund()` queues `queueReceipt('refund', refundId)` when Paystack processed it. Job `receipts.send` (`layers/booking/server/plugins/receipts.ts`).
- **SMS (#44, D102):** the receipt as an SMS (`receiptSms()` through `gsmText()`, about two parts) goes through `sendSms()` in `server/utils/sms.ts`: Arkesel for Ghana mobiles (`ghanaMobile()`), the outbox first. A clear refusal is `failed` and retried; an unclear answer is recorded as sent with the reason, never resent. A landline or short number is `no_address`; no route outside Ghana yet (`not_configured`).
- **Which channel (#401, D148):** `sendReceipt()` hands the receipt to `notifyGuest()` (`server/utils/notify.ts`), the one dispatcher for guest messages: WhatsApp to the phone first while it is on (#43, D299, `docs/code/58-whatsapp.md`; skipped while off), SMS to the phone when WhatsApp didn't get through, and the email as the copy whatever the phone got. A held message counts as reached, so staging never falls through from a held WhatsApp to a text. Each channel is its own `receipt` row, claimed by `receiptLedger()`: a repeat or a retry sends only the channels that haven't gone. A refusal on any channel throws `MessageRetry` after the others have gone, and the job retries. Each attempt writes one audit row (category `messages`, action `payment_receipt` or `refund_receipt`, the booking's id; details: code, channel, outcome, the reason; never an address or the text).
- **Sending:** `sendReceipt()` in `layers/booking/server/utils/receipts.ts`. It finds the payer's email and phone (the organiser's are on the booking), reads `receiptSettings()`, builds the message with `receiptMessage()` and `receiptSms()` (`layers/booking/shared/utils/receipt.ts`, pure) and passes them to `notifyGuest()`. The `receipt` row (unique kind, subject and channel; migration 0033; RLS select for the host's members) is claimed per channel atomically (a new row, or one that failed, wasn't configured, or was left sending for 10 minutes), and passes Resend an idempotency key `receipt-<kind>-<id>`. The queue is `stately`, so at most one job waits per receipt. Status: sending (claimed), sent (with the provider's id), held (the outbox kept it back), no_address, not_configured (which settings are missing, or no Resend key), failed (the job retries).
- **Booking view:** `receipts: [{ kind, for (the payment's reference), channel, status, sentAt }]`.
- **Tests:** `tests/unit/booking/receipt.test.ts` (the text), `tests/unit/platform/no-sender-in-code.test.ts`; `tests/unit/platform/sms.test.ts`; `tests/unit/platform/notify.test.ts` (the channel order, SMS when WhatsApp doesn't reach, once per channel, the audit rows); smoke step "Receipts by email and SMS after each payment and refund (#41, #44)": `scripts/receipt-check.mjs` (with a stand-in Arkesel on port 4011). The smoke environment sets `NUXT_PUBLIC_SELLER_NAME`.

## The back office: Home, Today and bookings (#45, D104)

Host Home (`layers/dashboard/app/pages/admin/[tenant_slug]/index.vue`) fetches `GET /api/host/:slug/home` for its cards, chart and latest bookings (`HomeStats`, `HomeChart`, `HomeSales`, fed by props, not samples), and shows `HostTodayLists` (`layers/booking/app/components/`), which fetches `GET /api/host/:slug/today` and looks again every minute. Other organisations get 404 from the home route, which the page reads as "not a host". Staff read bookings through `layers/booking/server/api/host/[slug]/`:
- `home.get.ts` returns `homeForHost()` (dates `from`/`to`, at most 400 days, and `period`);
- `today.get.ts` returns `todayForHost()`;
- `bookings/index.get.ts` returns `listBookings()`;
- `bookings/[code]/index.get.ts` returns `staffBooking()`.

All four are in `layers/booking/server/utils/staffBookings.ts`, use `requireHostAccess(event)` (any member) and answer `private, no-store`. The pure parts are in `layers/booking/shared/utils/staff.ts`, tested by `tests/unit/booking/staff.test.ts`:
- what is late and which list it goes in;
- the chart's buckets: `revenueBuckets()`, by Ghana's clock, weeks from Monday, every bucket present;
- the change against the days before: `previousRange()`, `changePercent()`.

- **Home's numbers:**
    - bookings and guests are bookings created in the dates, not `expired`;
    - money collected is `payment.status = 'success'` by `paid_at`;
    - attention is open `money_attention` rows joined to the host's bookings by code;
    - the latest ten carry the name, never the phone or email.
- **Paid** in the list and Today is one SQL expression (`netSql`): successful payments less processed refunds. It spells out `"booking"."id"`, because Drizzle prints `${booking.id}` as a bare `"id"`, which inside a subquery means the payment's own id (`docs/learnings.md`).
- **Search** matches code, name and email with `ILIKE` (with `%`, `_` and `\` escaped), and the phone by its digits once at least 6 are typed (a leading 0 dropped). The search words stay out of the URL (`sessionStorage` for the tab): they can be a guest's name, phone or email.
- **The guest's link and WhatsApp** (`guestLink`, `whatsapp`) are filled only for `canEdit` (owners, admins, sys-admins), with `bookingToken()` like the guest's own page. There's no message for a request. A quote's message names the deposit, or the whole amount when the deposit is the total (D57).
- **History** comes from `audit_log` rows for the booking, with the person's name. `safeDetails()` drops any detail key that could hold contact details, and the page words every action and status.
- **Actions** use the existing routes. Three things changed with #45:
    - `quote.post.ts` asks for `reason` on each line whose price differs from the line's last amount (else its unit price × units) and audits `booking.price_adjusted`;
    - `cancel.post.ts` asks for `reason` with `full_refund` and audits `booking.refund_override`;
    - `lines/[product]/answer.post.ts` answers 404 for another host's booking first, then requires two-step sign-in from anyone who declines.
- **Checks:**
    - `scripts/back-office-check.mjs` (the smoke test's "Back office" step): Home's numbers, the lists, search and escaping, roles, reasons, two-step on No;
    - `scripts/cancel-check.mjs`: the full-refund reason;
    - `scripts/quote-check.mjs`: a requote with a reason;
    - the host-B checks in `scripts/api-cross-tenant.mjs`.

## Check reminders (#518, D189)

- `layers/catalogue/shared/utils/checkReminders.ts`: `remindersFor(check, today, timings)` says which of `warn` (from 30 days before the last day) and `day` (the last day, to 3 days after; both System → Reminders', #660, D274) a check has earned; `reminderKey()` keys each by partner, kind, last day and stage; `reminderMessage()` builds the email from the partner, check, products and stops only.
- `layers/catalogue/server/utils/checkReminders.ts`: `runCheckReminders()` reads each host's due checks from `checksDue()` (Home's card), inserts reminders into `check_reminder` (unique per host and key; RLS: members read), then `tellHost()` marks stale untold ones `none` and sends the rest in one email through `resendInstance` to `NUXT_ATTENTION_EMAILS`, else the host's owners, else the super admins.
- `layers/catalogue/server/plugins/checkReminders.ts`: queue `checks.remind` (singleton policy), every minute.
- Checks: `tests/unit/catalogue/check-reminders.test.ts`; `scripts/check-reminder-check.mjs` in the smoke test; `scripts/rls-cross-tenant.mjs` (`check_reminder`).

## Late alerts (#397, D129)

- `layers/booking/shared/utils/lateAlerts.ts`: `lateAlerts(today)` turns Today's red items (quote requests, quotes out, balances; partners are left to the partner sweep's own `partner_timeout` email) into alerts keyed `kind:code[:due]`, from each item's code, title and due only (never `detail`, which names the guest); `sortUntold()` splits a host's untold alerts into those still red and the stale ones; `lateAlertMessage()` writes the one email per host.
- `layers/booking/server/utils/lateAlerts.ts`: `runLateAlerts()` inserts each host's alerts into `late_alert` (unique per host and key; RLS: members read), then `tellHost()` marks stale untold ones `none` and sends the rest (up to 500) in one email to `attentionRecipients()` through `resendInstance` (the outbox, D88), with an idempotency key from the sorted ids. Marked `email`, or `none` without an address or email key. A refused send keeps them and waits 15 minutes (in memory). Each host is tried on its own; failures log only the host's slug.
- `layers/booking/server/plugins/lateAlerts.ts`: queue `today.late` (singleton policy), every minute.
- Checks: `tests/unit/booking/late-alerts.test.ts`; `scripts/late-alert-check.mjs` in the smoke test (raised once, told, `none` with the reason when email isn't set up, not again after the next run, nothing about the guest); `scripts/rls-cross-tenant.mjs` (`late_alert`).

## Orders during the stay (#66)

A stay paid in full can order from its flat's card: `docs/code/62-in-stay.md`. An order's payment, holds and lines carry `stay_order_id`; `booking.total_pesewas` includes them and `booking.in_stay_pesewas` says how much. The trip's balance, refunds and checkout leave them out.
