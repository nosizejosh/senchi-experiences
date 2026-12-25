# 45 Gift cards, referral codes, affiliates and offer codes

#62, decisions D170 and D171. The manual is `docs/manual/25-gift-cards-and-codes.md`; the test plan `docs/test-plans/gift-cards-codes.md`.

## Settings (D170, D171)

All the rules live in one `platform_setting` row, key `codes`, read through `getCodeSettings()` (`layers/booking/server/utils/codeSettings.ts`) over `DEFAULT_CODE_SETTINGS` (`layers/booking/shared/utils/codes.ts`), which starts with everything off. `withDefaults()` keeps only known keys, so a setting added later has its first value and nothing unknown is stored.

- Saving (`PUT /api/admin/codes/settings`): `requireMoneyAdmin` (a sys-admin with two-step sign-in), a reason of 3 to 300 characters, `settingsProblems()` empty (422 lists each problem: the bounds are D170's and D171's tables), and `basedOn` equal to the stored `updatedAt` (409 otherwise). One save at a time (an advisory lock). Each save writes a `setting_change` row (before, after, reason, who) and an audit row with the changed fields.
- Each server process keeps the settings for 15 seconds (guest pages read them on every load); a save in that process drops the copy. Admin reads are always fresh.
- Forward only: a card copies `valid_until`, `refund_until`, `extend_days` and `host_ids` when made; a booking copies the referral or affiliate terms into `booking.code_terms` at submit.
- No end date (#549): months of 0 gives `valid_until` = `NO_END` (`9999-12-31`); pages and messages say it never runs out. Taxes on a card (at the sale or when spent) are in doc 50.
- `GET /api/codes/site` is the public part: the link window, whether cards are sold and the friend's offer. `plugins/linkDays.server.ts` reads it once per page into `useState('link-days')`, which the guest layout, the Book sheet and the privacy notice use.

## Gift cards (D170)

Tables (`server/database/schema/codes.ts`): `gift_card` (code unique, 12 characters `SNX-XXXX-XXXX-XXXX` from 12 random bytes, about 60 bits; status `pending | active | frozen | refunding | refunded | failed`; source `sale | referral`) and `gift_card_entry`, the ledger: every balance change is one entry (`issue`, `spend`, `refund_back`, `buyer_refund`, `freeze`, `unfreeze`) with the balance after it. `moveBalance()` (`giftCardLedger.ts`) is the only writer of a balance, always under `lockCard()` (`SELECT … FOR UPDATE`). RLS is on with no policies: only the server's admin connection reads them.

- **Buying** (`POST /api/gift`, `startGiftPurchase()`): the amount is checked against the settings, at most `cardsPerBuyerPerDay` cards a day to one address, a `pending` card with its terms, Paystack checkout with reference `GC-<8 hex>-1`. Nothing is issued here.
- **Issuing** (`settleGiftPurchase()`): only from the `payments.event` job after `verifyTransaction()` (a `GC-` reference), and from the reconciliation for a missed notice. The amount and currency must match the card, else the card is `mismatch`, nothing is issued and `payment_mismatch` is raised. A second notice finds the card active and does nothing. The card goes to `send_to` through the outbox (`resendInstance` or `sendSms`, D88); the audit row names the last four characters only. Josh is emailed once a day when the day's sales pass `dailyAlertPesewas`.
- **The card's page** (`GET /api/gift/<token>`): an HMAC-signed id like the booking link (D69). It never returns `send_to`.
- **Paying** (`POST /api/bookings/<code>/gift-card`, `payWithGiftCard()`): the booking's signed token; tries limited per address (`triesPerMinute`) and per booking (`triesPerDayPerBooking`). Under a lock on the booking then the card: the booking must still take payment (a live hold, a quote in date, or a balance due), `nextCharge()` says what's due, `spendRefusal()` says whether the card can pay, and it pays `min(balance, due)`. The payment row has `method = 'gift_card'`, `gift_card_id`, status `success` and reference `<booking>-<payer>-<attempt>-GC`; the booking then moves on through `advanceAfterPayment()`, the same code a Paystack charge uses (`settleCharge.ts`). This is the one place a payment is marked paid without Paystack: the money is already ours, on the card's ledger.
- **Part of a deposit**: `advanceAfterPayment()` leaves a booking that holds places alone while its net payments are below the deposit, and `nextCharge()` asks for the rest of the deposit, not the balance. Only on a first payment (`FIRST_PAYMENT`: quoted or awaiting payment): a confirmed or balance-due booking, for example one moved to a dearer day, is asked for the balance (#567). If the hold or quote runs out first, the hold sweep calls `returnCardPayments()`, which refunds the card payments back onto their cards; the booking then reads `refunded`, as with a late Paystack payment.
- **Refunds of a card payment** (any refund: a cancellation, a partner's no, the payments console) go through `refundPayment()` as before; `sendRefund()` sees `gift_card_id`, credits the card (`creditCardForRefund()`, once per refund row), moves its use-by date to at least `extend_days` away, and settles the refund as `processed` at once. No Paystack call.
- **Buyer refund** (`POST /api/admin/gift-cards/<id>/action`, `refund`): a sale card never used (balance = amount), inside `refund_until`; `createRefund()` on the purchase; the card is `refunding` until `refund.processed` (`settleBuyerRefund()`: by Paystack's id, by this try's ledger entry, which is the refund's reference, or by the purchase and the whole amount, D341), back to `active` on `refund.failed` (and `refund_failed` raised) or a clear no from Paystack. With no clear answer (`RefundUnclear`, D318) it stays `refunding` and is raised (`gift_refund_unclear:<card id>`), and card 3 refuses its purchase until that is resolved.
- **Freeze** and **unfreeze**: a reason and `confirm`, an entry and an audit row.
- **Monthly totals** (#538, D227): `cardMonthly()` (`layers/booking/server/utils/cardTotals.ts`) reads the ledger by month: issue entries of sale cards (sold, cards sold) and of referral cards (rewards), spend entries, refund_back entries with a `refund_id` (booking refunds), and buyer_refund entries less refund_back entries without one (Paystack turning a buyer refund down), with the card's taxes for those; the taxes in `tax_breakdown` of cards issued that month; cards whose `valid_until` fell in the month and has passed, with what they hold (never `NO_END`); and held at each month's end (entries up to then, cards valid on `least(next month, today)`). It reads the month before the range too, and `markAddsUp()` sets `addsUp` from `heldFromMoves()` and drops that month. `cardMonths()`, `markAddsUp()` and `cardMonthsCsv()` (`layers/booking/shared/utils/cardTotals.ts`, `tests/unit/booking/card-totals.test.ts`). Route `GET /api/admin/gift-cards/monthly?from=&to=&format=json|csv` (sys-admins, 24 months at most); `AdminCardMonthly.vue` on the Gift cards tab.
- **Reconciliation**: our side counts only `method = 'paystack'` payments; Paystack's `GC-` transactions are applied with `settleGiftPurchase()` and left out of the booking comparison.

## Referral codes (D171)

A referral code is a `promo_code` row with `kind = 'referral'` and `owner_booking_id`. Stored without the dash (`AKO7K2Q`), shown with it (`showReferralCode()`).

- **Pricing** (`checkPromo()` in `planQuote.ts`): the friend's amount and minimum come from the settings, for any occasion, while referral codes are on; no uses-left count.
- **Submit** (`submitBooking()`): `referralRefusal()` refuses the owner's own phone or email and a guest who already has a booking with a payment; the booking copies `{ kind: 'referral', code, ownerBookingId, referrerRewardPesewas, referrerCapPerYear }`. A late payment keeps the code (`promoStillFree()` treats referral codes as unlimited).
- **The hourly job** (`codes.hourly`, `runCodeJobs()` in `referrals.ts`, at 20 past): `issueReferralCodes()` gives one code per phone or email after the first paid booking or completed trip (the setting); `rewardReferrers()` gives the owner a `referral` gift card once the friend's trip is done, within the yearly cap, once per friend's booking (`referral_settled_at`); a booking refunded in full earns nothing. "Done" means status `paid` or `completed` and every line's day before today: nothing moves bookings to `completed` yet.
- The booking page shows the guest's code (`bookingView().referral`, `ReferralShare.vue`).

## Affiliates (D171)

`affiliate` (slug, name, an optional own share, Paystack's recipient code, never a number) and `affiliate_earning` (one per booking, `owed | paid`).

- **Attribution**: `?ref=<slug>` is read by `readAttribution()` (medium `partner`). The phone sends `ref: { slug, days }` (days since the first click, `cameFromRef()`) with the quote and the booking. Inside the link window and with the affiliate active, `linkedAffiliate()` makes the booking theirs: `affiliate_id`, medium `affiliate`, and the share copied into `code_terms`.
- **Money off on the link** (`checkAffiliateLink()`): the setting's amount, applied like an offer code. The booking keeps it under `promo_code = AFF<slug>` (`affiliateCodeOf()`, so `booking_discount_check` holds); no guest can type that code and nothing counts its uses. The booking page shows "Your link's offer".
- **Earnings** (the hourly job, `recordAffiliateEarnings()`): once the trip is done and money stayed in, `bookingMargin()` = each partner stop's amount less units × the partner's net rate, less the money off, less Paystack's fee (System → Payments, 1.95% by default, #659; the fee when the earning is worked out) of what came in by Paystack; the share is `affiliateShare()` under the copied terms.
- **Paying** on the payout list (#533, D228, `docs/code/38-payouts.md`): the build puts earnings of ended months on the affiliate's payout at the booking's host, from the smallest payout up; it's paid by hand or Pay now and its earnings follow it. `POST /api/admin/affiliates/<id>/paid` still marks this month's owed earnings **not on a payout** paid by hand (under the list's lock), from the smallest payout up; it refuses while any earning of an ended month is off the list (the build's), and names the affiliate's open payouts when the amount moved. `listAffiliates()` gives owed off the list, this month's (`byHandPesewas`, what the button pays), on the list and paid.

## Offer codes (D100, D171)

`PUT /api/admin/offer-codes` adds (`create: true`) or changes an offer code: `offerProblem()` checks the occasions, whole-cedi amounts, a minimum above the amount off, uses and dates. Each save sets `edited_at`, writes a `setting_change` (key `promo:<code>`) and an audit row. `scripts/seed-catalogue.mjs` loads a code only when it isn't there yet (`ON CONFLICT DO NOTHING`): after that the dashboard wins.

## Checks

- `tests/unit/booking/codes.test.ts`: bounds, codes, terms, spend refusals, buyer refunds, the rest of a deposit, receipts, referral codes, margins, offer codes.
- `scripts/gift-card-check.mjs` (smoke): the whole flow against the production build and a stand-in Paystack.
- `tests/unit/booking/came-from.test.ts`: the link window and `cameFromRef()`.
