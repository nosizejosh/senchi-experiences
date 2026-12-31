# 50 Trip companion: the day itself (#132, D204 to D207)

On the day of a trip, the trip hub leads with **Now**: what is happening, how long, who to call. Partners tap each stop's status; the guest checks in at a meeting place; family follow a link. Every status is a tap with its time. Nothing is tracked, and no location is ever sent or kept. Design: the "Trip companion (#132)" row of the v2 guest concepts canvas (B's Now card, A's sky as See the whole day).

## Files

| File | What it does |
| --- | --- |
| `server/database/schema/booking.ts` | `trip_event` (every tap; an undo is a row naming the tap it takes back), `trip_share` (the family link: its hash, when it ends, when stopped, how often opened), `trip_contact_view` (each time a driver saw the lead guest's number). Migration `0056_trip_companion.sql`; RLS: the host's members read events and views, shares are the server's alone |
| `layers/booking/shared/utils/liveDay.ts` | The rules, pure: the taps a stop has, `tapProblem()`, `standing()` and `latest()` (undo), `canUndo()` (2 minutes, same side), `nowWords()` (the Now card), `pickupLate()` (15 minutes after the time with no Here or Picked up; System → Reminders' `rules.live_day`, sent with the live view as `timings`, #660, D274), `currentStop()`, `thenList()`, `isLiveDay()` (first stop's day to the day after the last), `nearMeetingPlace()` (300 m by default, `rules.live_day`), `contactWindowOpen()` (2 hours either side of a pick-up), `shareEndsAt()`, `familyHeadline()`. Unit tests: `tests/unit/booking/liveDay.test.ts` |
| `layers/booking/server/utils/liveTrip.ts` | `liveStops()` (each line's held departure, else the trip card's laid-out time, each tied to its line, with who runs it and, for a transfer, the partner's business number), `liveEvents()`, `guestLive()`, `guestCheckin()`, `setShare()`, `shareFor()`, `familyView()`, `partnerTap()`, `partnerToday()`, `transferContact()` |
| `layers/booking/server/api/bookings/[code]/live.get.ts` | `GET /api/bookings/:code/live?token=`: the day for the trip hub, or `{ live: false }` |
| `layers/booking/server/api/bookings/[code]/checkin.post.ts` | `POST /api/bookings/:code/checkin`: `{ token, line, how }` or `{ token, line, undo }`; a strict body, so a position is refused |
| `layers/booking/server/api/bookings/[code]/share.post.ts` | `POST /api/bookings/:code/share`: `{ token, on }` |
| `layers/booking/server/api/live/[token].get.ts` | `GET /api/live/:token`: what family see; `?poll=1` isn't counted as an opening |
| `layers/booking/server/api/partner/[slug]/lines/[id]/status.post.ts` | `POST /api/partner/:slug/lines/:id/status`: `{ kind, minutes }` or `{ undo }`; owners and admins |
| `layers/booking/server/api/partner/[slug]/lines/[id]/contact.get.ts` | `GET /api/partner/:slug/lines/:id/contact`: the lead guest's first name and phone, a transfer only, inside its window; each view kept |
| `layers/booking/server/api/partner/[slug]/home.get.ts` | Home now carries `today` (`partnerToday()`) |
| `layers/booking/app/components/LiveDay.vue` | The Now card, Then, See the whole day (the sky with a Now line), check-in with Tell me when I arrive, Share my trip. Guest: no Nuxt UI |
| `layers/booking/app/utils/arrivalWatch.ts` | The browser's own location, compared with the meeting place on the phone; loaded with `import()` only after Allow |
| `layers/booking/app/pages/booking/[code].vue` | `<LazyLiveDay>` in the trip's window; Next up hides while it is live |
| `layers/booking/app/pages/live/[token].vue` | The family's page, `noindex` |
| `layers/booking/app/components/PartnerToday.vue` | Today on the Partner Home: taps, the minutes, Undo, the lead guest's number for a pick-up |

## How the day is worked out

The stops come from the same layout as the trip card (`layoutDay()` then `tripStops()`), each tied back to its line by product and day of the trip. A stop's time is the departure its line holds (the partner's own slot) when it has one, and the layout's planned time when it doesn't. The layout puts a transfer at its held departure too since #566 (it used a fixed pick-up time before), so the trip card and the Now card agree. The day is live from the first stop's date to the day after the last (Accra is GMT, so dates are UTC dates).

The current stop is the first that is not Picked up or Back. The Now card's words come from the latest standing tap on it: a partner's, or the guest's own check-in. They say what the partner said and when ("about 40 minutes, as Senchi Transfers told me at 06:20"), never where anyone is. A pick-up with no Here or Picked up 15 minutes (System → Reminders) after its time turns to "I haven't heard from your driver" with Call and Ask a person. Call rings the partner's business number, or the driver's own once that is switched on and a driver is entered ([82](82-trip-days.md#drivers), #1289), when the card also shows their name, number and car.

## Taps

A transfer has On my way (the driver picks 10, 20, 30, 40 or 60 minutes), Here and Picked up. Every other stop has Guests arrived, Boarding and Back. The partner may tap on the stop's day and the day after, on a booked stop that isn't cancelled or declined. The latest tap can be undone for 2 minutes by the side that made it. Rows are never changed.

## Check-in

**I'm here** posts a check-in. **Tell me when I arrive** shows what it does, then loads `arrivalWatch.ts`, which asks the browser for the location and compares it with the product's `lat` and `lng` (#135) on the phone. Within 300 m (System → Reminders, sent as `timings.nearMetres`) it posts a check-in with `how: 'noticed'`. Refused or off: the switch says so and I'm here still works. A tap after the phone has said it's further than 300 m asks first. The server never receives a position: the route's body is strict, and the unit test `tests/unit/guest/trip-companion.test.ts` fails one that names `lat` or `lng`.

## Share my trip

One open link per booking. The token is an HMAC of the share's row id with a key derived from the auth secret, so the guest's page can show the same link again; only its sha256 is stored. It stops at the end of the day after the trip's last day, or at once when stopped. Family see the sharer's first name (read from the booking each time, so forgetting a guest, D125, clears it), the stops with times and who runs them, and the day's headline. No surprise (D180) can be shared.

## The driver and the guest's number

`GET …/contact` answers only for a transfer, only from 2 hours before its laid-out time to 2 hours after, only to the partner's owners and admins. It writes a `trip_contact_view` row first and returns the first name and phone. The number never goes to a log or an audit event. This amends D80 and D169 for transfers only (D205).

## Checks

- `tests/unit/booking/liveDay.test.ts`: every rule, worked through a Lake day-out.
- `tests/unit/guest/trip-companion.test.ts`: the location code loads only on Allow; no Nuxt UI, toast or vue-i18n in guest files; check-in takes no position; the family's view reads nothing private.
- `scripts/rls-cross-tenant.mjs`: the three tables by host, partner and no organisation.
- `scripts/api-cross-tenant.mjs`: another organisation can't tap, or read a guest's number, on Senchi's partner's stop.
- `scripts/trip-companion-check.mjs` (smoke): the whole day against the production build. See its header.
