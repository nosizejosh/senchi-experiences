# 66 Channel calendars

Airbnb, Booking.com and other channels for a stay, by iCal (#65, D316). The host's guide is [09 Catalogue](../manual/09-catalogue.md#channels).

## Where things are

| Piece | File |
| --- | --- |
| Reading and writing iCal; careful: anything not whole is a `CalendarError`, never empty | `layers/booking/shared/utils/ical.ts` |
| Channels, the rule group, link checks, a night's kind, `isEcho()`, the host's email | `layers/booking/shared/utils/channels.ts` |
| Nights with more parties than rooms, shared spaces included | `layers/booking/shared/utils/stayClash.ts` |
| Tables: `channel_feed`, `channel_night`, `channel_served`, `stay_clash` (RLS on, no policy) | `server/database/schema/channels.ts` |
| Fetching an address a host typed: public addresses only, checked as it connects and at each redirect; 1 MB; errors never name the link | `layers/booking/server/utils/channelFetch.ts` |
| Reading a feed, the ones due, the ones before a booking; the nights we give a channel | `layers/booking/server/utils/channelSync.ts` |
| Channel nights for `readStaySpace()` | `layers/booking/server/utils/channelNights.ts` |
| The signed link, its version | `layers/booking/server/utils/channelLink.ts` |
| Finding clashes and emailing hosts | `layers/booking/server/utils/stayClashes.ts` |
| The job, every 5 minutes (`channels.sync`) | `layers/booking/server/plugins/channels.ts` |
| Public: our calendar | `GET /api/calendar/:feed.:version.:signature.ics` |
| Host routes: list, connect, change, disconnect; mark a clash dealt with | `/api/host/:slug/products/:id/channels`, `/api/host/:slug/clashes/:id` |
| The card | `layers/booking/app/components/AdminStayChannels.vue` |

## A night's kinds

| Kind | From | Closes this stay | Takes rooms sharing its space | Counts towards a clash |
| --- | --- | --- | --- | --- |
| `booking` | Airbnb "Reserved"; another channel's "Reserved" or "Booked" | Yes | Yes | Yes |
| `closed` | Airbnb "Not available" | Yes, unless the feed's `closed_counts` is off | No | No |
| `unclear` | Booking.com, always; anything else | Yes | Yes | Yes |

An echo counts for none of these.

## Echoes

A channel that imports our calendar closes those dates, then exports them back. `channel_served` keeps, per feed and night, when we first told the channel (`first_served_at`) and when we stopped (`dropped_at`). `channel_night.first_seen_at` is when we **asked** for the calendar that first had the night.

- First told, then seen: an echo, while we still say so. When the channel reads that a night is free, its own calendar has `ECHO_MINUTES` to stop showing it; a read after that which still has it means it is theirs, because they may have sold it since.
- Seen, then told: theirs. A real double booking.
- The channel says it's a booking: theirs, always. When that becomes a closed date, the booking was cancelled and it counts as first seen then.
- Another link for the same feed starts `channel_served` again: it may be another listing.
- Someone opening our link in a browser is not the channel reading it: they get the calendar and nothing is noted (`Sec-Fetch-Mode: navigate`).
- What can't be told: Booking.com cancels a booking on a night that is also sold here, and keeps it closed because we say so. Its night looks the same, so the clash stays until **Dealt with**.

`calendarFor()` reads their calendar before answering with ours, so a booking they took just before they fetched ours is seen first. If that read fails, new nights are told but not noted: a real clash then still shows, at the cost of a false one.

## One calendar (#145, D317)

`readStayCalendar()` (`layers/booking/server/utils/stayCalendar.ts`) puts together, for one host and a run of nights, the same reads the site sells from: holds and booked places, `readChannelNights()` without echoes, `slotsFor()` for what is on sale, and `readStaySpace()` for rooms sharing a space. `stayRows()` (`shared/utils/stayCalendar.ts`) lays each stay's parties into rows, a second one only where two share a night. Dates closed by hand on a channel whose `closed_counts` is off are left out, because they are on sale here. `channel_night.event_on` keeps two of a channel's bookings in a row apart. `GET /api/host/:slug/calendar` answers members with names and codes, never contact details; the page is `/admin/:slug/calendar`.

## Tests

- `tests/unit/booking/channels.test.ts`, `channel-fetch.test.ts`, `stay-space.test.ts`
- `scripts/channel-check.mjs` (smoke, money group) with a stand-in channel on `NUXT_CHANNEL_TEST_BASE`, honoured only on localhost outside production
- `tests/unit/booking/stay-calendar.test.ts`
- `scripts/rls-cross-tenant.mjs`, `scripts/api-cross-tenant.mjs`
- `docs/test-plans/channels.md`
