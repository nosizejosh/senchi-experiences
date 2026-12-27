# 46 Weather-aware plans (#135, D181)

Forecasts for the outdoor stops of booked trips, a warning to the guest when one crosses the partner's lines, and a move the partner says yes or no to, or staff record it for a partner with no login (#536, D229); the guest is told the answer. Design: the "Weather-aware plans (#135)" row of the v2 guest concepts canvas (A's card, B's options).

## Files

| File | What it does |
| --- | --- |
| `server/database/schema/catalogue.ts` | `product.lat`, `lng` (both or neither), `outdoors`, `weather_rain_mm`, `weather_wind_kmh` (either may be null) |
| `server/database/schema/booking.ts` | `booking_line.weather` (`LineWeather`: when checked, rain, wind, temperature, over, the better departure and every option), `weather_told` (per channel), `weather_kept_at`, `move_to`, `move_asked_at`, `move_notified_at`, `move_answer`, `move_answered_at`. Migration `0055_weather_plans.sql`. `move_answer_told` (per channel, the guest told the answer; `0060_move_answer_told.sql`, D229) |
| `layers/booking/shared/utils/weather.ts` | The rules: reading MET Norway's JSON, the hours a stop touches, the worst of them, crossing a line, `lineWeather()` (over, options, the better one), `weatherDue()` (7 days; daily, hourly on the day), and the words of the guest's warning and the partner's notice. Unit tests: `tests/unit/booking/weather.test.ts` |
| `layers/booking/server/utils/weatherPlans.ts` | `weatherConfig()` (on with `NUXT_WEATHER_USER_AGENT`; a stand-in base only on localhost outside production), `forecastHours()` (cached per place until Expires, at most an hour), `checkWeather()` (the job), `guestWeatherChoice()` (keep, or ask to move), `notifyPartnerMoves()` (the partner, or staff for one with no login), `answerMove()` (moves the places under slot locks; the partner's or staff's), `partnerMoves()`, `tellMoveAnswers()` (the guest told the answer) |
| `layers/booking/server/plugins/weather.ts` | The hourly job at 17 minutes past (Accra) |
| `layers/booking/server/plugins/partnerTimeouts.ts` | Also tells partners (or staff) about moves, and guests about answers, every minute |
| `layers/booking/server/api/bookings/[code]/weather.post.ts` | `POST /api/bookings/:code/weather`: the guest's keep or move, with the booking's signed token |
| `layers/booking/server/api/partner/[slug]/lines/[id]/move.post.ts` | `POST /api/partner/:slug/lines/:id/move`: the partner's yes or no (owners and admins) |
| `layers/booking/server/api/host/[slug]/bookings/[code]/lines/[product]/move.post.ts` | `POST /api/host/:slug/bookings/:code/lines/:product/move`: staff record the yes or no (`{ answer, day }`; host owners, admins, sys-admins; D229) |
| `layers/booking/app/pages/admin/[tenant_slug]/bookings/[code].vue` | The move waiting on a stop, with Yes and No for owners and admins |
| `layers/booking/app/components/WeatherNotice.vue` | The card on the booking page (guest, no Nuxt UI) |
| `layers/booking/app/components/PartnerHome.vue` | Moves to answer, with Yes and No |
| `layers/catalogue/app/pages/admin/[tenant_slug]/catalogue/products/[id].vue` | Where on the map, Happens outdoors, and the two lines |

## How a stop is judged

Only stops due a look are read (the `checkedAt` test is in the query), 200 at most a run. A place whose forecast fails isn't asked again for 30 minutes.


The stop's hours are from its start to its end (its minutes, at least one hour); the worst rain and wind over them count. It is over when either reaches the partner's line. Every other departure that day is judged the same way, with room worked out from its slot (the line's own places count as its); the better one is the closest in time that is under the lines and has room, the earlier on a tie. A departure the forecast doesn't reach yet counts as over. Slots for that day are made from the schedule if the nightly sync hasn't.

## Moves

`guestWeatherChoice()` (by product and day of the trip, so a product on two days is two stops) allows one ask per stop: the forecast over the line, the day not started, a supplier on the stop (any, since D229), and a departure from `movableDepartures()`: room, the product's notice ahead, and no overlap with the booking's other stops that day (`weatherClashes()`). `checkWeather()` stores `askable` with the forecast, and the card and the warning offer a move only when it's true. `answerMove()` takes the partner (`{ partnerId }`, their own stops) or the host (`{ hostId }`, any stop on its bookings), locks the booking, then the line, then the slots in id order (the order `releasePlaces()` and `moveBooking()` use), and refuses once the day has started. `moveBooking()` clears a move asked for the old day.

## Messages

The guest's warning goes once per stop through `notifyGuest()` (kind `weather_alert`), each channel claimed on `booking_line.weather_told`; a channel that failed is tried again on the next run. Not sent when the guest kept the time or already asked to move. The partner's notice goes once per move (each message its own `message_log` row before it goes, tried again for a day after a stop or a refusal, and raised for a person to call then, or after an hour for a stop tomorrow; `move_notified_at` is set once nothing is left to try; `sendOnce.ts`, #949, D398), by email to owners and admins and SMS to the business number, through the outbox, audited as `partner.move_told` with no address. A partner with no login, or the host's own stop, is the host's owners' and admins' email instead (else the super admins), with the booking's link (`moveStaffNotice()`; `staff: true` in the audit). One WhatsApp still owes (Meta said to wait and no text covered it, or the send crashed) goes from the minute job, `tellWarningsAgain()`: `whatsappOwes()` finds it in `message_log` and `takeOwed()` takes it, once in 10 minutes (#831, D362). `tellMoveAnswers()` and `tellChangeEvents()` ask `dueAgain()` and `takeAgain()`, which also hold back a refused text or email while Meta says to wait.

Once answered, `tellMoveAnswers()` tells the guest once (kind `weather_move_answer`; `moveAnswerMessage()`), each channel claimed on `move_answer_told`; WhatsApp, claimed in `message_log`, is noted there once it has it (`noteWhatsApp()`, as in `weather_told`), or the job would take the answer up again every minute (#817, D349). Every channel is claimed and recorded only while the stop still has the day and time the message was about. Only a `failed` channel is tried again (`lineLedger(…, ['failed'])`): this job runs every minute, so a channel that can't be sent (`not_configured`, `no_address`) would otherwise be tried 1,440 times a day. Answers from the last two days, until the stop's day has passed. The idempotency keys of the staff email and the answer carry the ask's time, so a stop asked again after Change the date is told again.

## Checks

- `tests/unit/booking/weather.test.ts`: the rules.
- `scripts/partner-portal-check.mjs` (smoke), with a stand-in MET Norway on `NUXT_WEATHER_API_BASE`: the forecast and the better departure saved, one request at the place with a User-Agent, the guest warned, the options on the booking page, a wrong token, a time it doesn't run, a second ask while one waits, nothing moving before yes, the partner's Home, the minute job's notice, a member refused, yes moving the places between slots, answering twice, no, and keep. Then a partner with no login (D229): the ask allowed, staff emailed and not the partner, the host route's sign-out, the partner's people and a member of the host refused, a bad answer and a wrong day, staff's yes moving the places, audited as staff's, answering twice, the guest told once, and a `not_configured` channel not tried again by the next minute's run.
- `scripts/api-cross-tenant.mjs`: another host can't record a move on Senchi's booking.
