# 53 Weather changes: the next day or an indoor swap

Decision D261 (#590). A weather-hit outdoor stop moves to the next day, or is swapped for an indoor stop of the same host, with the price difference paid or sent back. It sits beside D181's same-day move (`weatherPlans.ts`), which stays as it was.

## Where it lives

| Piece | File |
| --- | --- |
| Rules, money and messages (pure, unit-tested) | `layers/booking/shared/utils/weatherChange.ts`, `tests/unit/booking/weather-change.test.ts` |
| Server: offers, ask, answers, hold, pay, apply, end, refund, messages, views | `layers/booking/server/utils/weatherChanges.ts` |
| Applying a paid change | `settleCharge()` calls `settleChangePayment()`; `refundIfOwed()` calls `changePaymentRefund()` |
| Minute jobs | `layers/booking/server/plugins/partnerTimeouts.ts`: `endChanges()`, `notifyChangeAsks()`, `tellChangeEvents()`, `tellRefundsToSend()` |
| Guest | `GET`/`POST /api/bookings/:code/weather-change`, `POST /api/bookings/:code/weather-change/pay`; `WeatherNotice.vue` |
| Partner | `POST /api/partner/:slug/weather-changes/:id`; `PartnerHome.vue` |
| Staff | `POST /api/host/:slug/bookings/:code/weather-changes/:id/answer` and `/refund`; `AdminWeatherChanges.vue` |
| Proof | `scripts/weather-change-check.mjs` (smoke, money group), `scripts/api-cross-tenant.mjs` |

## The settings (#651, D268)

System → Weather (`layers/booking/app/pages/admin/[tenant_slug]/system/weather.vue`) saves the group `WEATHER_RULES` (`layers/booking/shared/utils/weatherRules.ts`) as the platform setting `rules.weather`, through the business-rules pattern (`layers/shared/shared/utils/ruleSettings.ts`, `server/utils/ruleSettings.ts`, `GET`/`PUT /api/admin/rules/:group`, `AdminRuleSettings.vue`; docs/code/55). `changeOffers()` reads the rules of the moment (`rulesNow()`, 15 seconds a process): `shares` (in `cantChange()`), `nextDayMoves` (applied next-day changes of the line are counted; `nextDayOf()`), `maxSwaps` (`pickSwaps()`; 0 skips the search) and `swapRefund`/`swapRefundPercent` (`swapRefund()`: the terms, everything paid for it, or a percentage of it). `askChange()` keeps them on the row (`rules`). `holdChange()` reads the row's (`rulesAsMade()`; none means the defaults): `payHours` and `beforeStopHours` (`changeDeadline()`) and the swap's refund. `refundIfOwed()` asks `changeLatePayment()`: `raise` leaves the payment, raises `refund_not_started` once (`change_late:<payment>`), `tellRefundsToSend()` emails the host's owners and admins once (`told['late:<payment>']`), `staffChanges()` lists it as `paymentsToRefund`, and `refundChangePayment()` (the refund route with `paymentId`) refunds it in full, `late_payment`.

## The table

`weather_change` (tenant-owned by the booking's host, RLS for members to read, only the server writes). One row per ask, with the System → Weather rules it was asked under (`rules`); a partial unique index keeps one open (`asked` or `held`) per stop. It keeps the priced snapshot (`added`, `refund`, `difference`, totals before and after, and in `priced` the quote engine's lines and partners' rates), the suppliers with their answers (`suppliers`, jsonb), the deadline (`hold_until`), what to pay or send back (`pay_pesewas` or `back_pesewas`, never both), and what the guest is told (`events`, and `told` per event and channel). Holds and payments point at it (`hold.weather_change_id`, `payment.weather_change_id`); a swapped-out line carries `swapped_at`.

## The flow

1. **Offers** (`changeOffers()`): refused while the booking is being paid, isn't going ahead (`confirmed`, `balance_due`, `paid`), is paid in shares, or the stop isn't outdoors and over its line, or its day has come, or another change or D181 move waits. The next day (`nextDayOf()`): inside a trip, the stop's next day; on the last day, only with a night-priced stay whose next night has room (one more night). The next day's forecast must reach it and be under the lines, and the departure must have room. Swaps: up to three of the host's published indoor `experience`, `meal` or `day_pass` products, not on the booking, with room at the stop's time, closest in price (`pickSwaps()`). Each is priced by `planDay()` on its own date. Next day: added = the stop on the new day (+ the night), refund = the stop's old price; swap: added = the new stop, refund = `droppedRefund()` (D84's line rule, from the trip's first day). Difference = added − refund (`changeMoney()`).
2. **Ask** (`askChange()`): priced again and must still be offered; suppliers are the stop's partner (next day), the stay's (one more night) and the swap's; a stop or stay the host runs names the host.
3. **Answers** (`answerChange()`): under the booking's lock, then the change's. A partner answers every role it holds; staff answer for one supplier. One no: `declined`. The last yes: `holdChange()` works the money out again for today (a swap's refund on the day of the yes), takes the deadline (`changeDeadline()`: 24 hours after, 2 hours before the new stop, or 2 hours before the stop as it stands, whichever is first; none left ends it), locks the slots in id order and holds the places with `active` holds pointing at the change. More to pay: `held` until the deadline. Otherwise `applyChange()` at once.
4. **Pay** (`startChangeCheckout()`): the organiser's balance payment for `pay_pesewas`, `weather_change_id` set; reused within 30 minutes. Paystack's notice → `settleCharge()` marks it paid and calls `settleChangePayment()`, which applies the change only if Paystack's record says it was paid by the deadline and it's held (or ended unpaid by the minute job meanwhile, its places still free), and records the payment as `applied_payment_id`. Otherwise nothing changes and `refundIfOwed()` refunds the payment in full (`late_payment`); so does any other payment for the change.
5. **Apply** (`applyChange()`): the change's holds become booked (a run-out one needs its place free), the old stop's places go back. Next day: the line moves a day (its partner's rate kept, the engine's price for the new day), weather fields cleared; one more night is a new line on the stay (today's rate) and `booking.nights` grows. Swap: the old line is `cancelled` with `swapped_at` (the payout list counts it as a late cancellation from that day, D84), and a new `accepted` line takes the holds. Then the total (the booking's total under the lock plus the difference, so two stops' changes add up), what goes back (what's paid above the new total, up to the difference), deposit, balance and status follow, and the taxes are worked out again. New lines take their partners' rates as they are that day.
6. **End** (`endChanges()`, every minute): held past the deadline (`unpaid`), asked when the day has come (`day_started`), or the booking ended (`booking_ended`); its active holds are released.
7. **Money back** (`sendChangeRefund()`): owners and admins with two-step sign-in and `confirm`, only while the booking is going ahead; claimed under the booking's lock, spread over the payments newest first as pending refund rows (`admin`), then sent. A later guest cancellation counts what a swapped-out stop kept (`planCancel()`'s `keptAlreadyPesewas`).
8. **Messages** (`notifyChangeAsks()`, `tellChangeEvents()`, `tellSupplier()`): the ask to each supplier; each step to the guest; the outcome to every supplier and, on a swap, to the dropped stop's partner; a partner with no login through the host's owners and admins.

## Not in this

Moving to a day other than the next, swaps across hosts, partners setting their own weather lines, and changes on bookings paid in shares (who pays the difference is the organiser's call; until then the guest asks a person).
