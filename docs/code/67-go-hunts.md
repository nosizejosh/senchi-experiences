# 67 Go hunts

Decisions [D383](../decisions/D383-go-hunts-rounds-or-a-town-with-two-views.md) (how it is played) and [D386](../decisions/D386-a-hunt-is-opened-for-one-group-and-found-by-a-word.md) (the first slice, #934); by the ticket [D517](../decisions/D517-a-public-hunt-is-decided-at-its-cutoff.md) and sponsors [D518](../decisions/D518-a-sponsor-is-a-name-in-chosen-places-and-gets-counts.md) (#1114), and ticket holders in the lobby [D524](../decisions/D524-a-ticket-is-a-place-on-a-team.md) (#1336), at the end. Manual: [39 Go hunts](../manual/39-go-hunts.md). Test plan: `docs/test-plans/hunts.md`.

| What | Where |
| --- | --- |
| Tables `hunt`, `hunt_team`, `hunt_player`, `hunt_find` | `server/database/schema/hunt.ts`, migration 0120. RLS on, no policy: only the server reads and writes, as for the shared plan |
| The rules both sides use: what stops a hunt, the sun, words, the wait, the order of teams, the drawing, the page's lines | `layers/trails/shared/utils/hunt.ts` (pure) |
| Its settings, System → Planner (`rules.hunts`) | `layers/trails/shared/utils/huntRules.ts`; a hunt keeps the ones it was opened under (`hunt.rules`) |
| What a player sees (`huntView()`), does (`huntAct()`); opening, cards, calling off | `layers/trails/server/utils/huntData.ts` |
| The way in from the plan's page, leaving, forgetting, a guest's own copy | `layers/trails/server/utils/huntPeople.ts`, called by `groupData.ts` and `guestData.ts` |
| The page | `/hunt/<the plan's code>`: `layers/trails/app/pages/hunt/[code].vue`, `HuntLobby`, `HuntPlay`, `HuntWordSheet`, `HuntFlag`, `useHunt()` |
| Back office | `system/hunts/index.vue` (open, list, call off), `system/hunts/[id].vue` (the cards, to print) |

## Routes

| Route | Who |
| --- | --- |
| `GET /api/hunts/:code` | the plan's members, by `x-group-member` (401 without; the link alone shows nothing). `?since=&state=` answers `{ same }` |
| `POST /api/hunts/:code/act` | the same: `team`, `ready`, `name`, `word`; `move` for organisers (403) |
| `GET /api/admin/hunts`, `POST …/check`, `POST …`, `POST …/:id/stop` | sys-admins |
| `GET /api/admin/hunts/:id/cards` | sys-admins: the one answer with the words and the coordinates |

## Things to keep

- **`huntView()` is built field by field.** Never spread a treasure or a hunt into it. `hunt.test.ts` reads its source for a word or a coordinate, and `hunt-check.mjs` searches every answer a player was given.
- **The wait and the guessing lock are checked before the word,** so an answer never says whether a word was right, and a team that has guessed five times can't score with a sixth.
- **Every change locks the hunt's row,** so two phones in a team make one find. Leaving a plan takes the hunt's row before the member's (`dropHuntPlayers()`), and an act looks again that its member is still in the plan. Where the plan's row is needed too, it comes first.
- **A hunt stands** while it isn't called off and hasn't ended. That ends by the clock, so `openHunt()` keeps one a plan under the plan's row, not an index.
- Opening and calling off move the plan's version, and joining a plan moves the hunt's, or open pages would miss it.
- **State comes from the clock,** not a column: `huntState()`. A page sends the state it has with `since`, or it would never learn that a hunt began.
- The page draws its frame on the server and asks for the rest with the token on the phone, so its link says nothing about the hunt, not even its name.
- A safety line changed means a new `HUNT_SAFETY_VERSION`.
- Forgetting a plan empties the marshals' names and numbers, where not to go, the reason it was called off, the players and the teams' names (`forgetHunts()`); times and counts stay.

## Checks

`tests/unit/trails/hunt.test.ts`; `scripts/hunt-check.mjs` (the server, smoke test, guest group) and `scripts/hunt-flow-check.mjs` (a hunt played on a phone in a real browser, axe at each step).

## Hunts by the ticket (#1114, D517)

| What | Where |
| --- | --- |
| Tables `hunt_ticket` (one dated hunt on sale), `hunt_ticket_booking` (what to do with each booking, once decided) | `server/database/schema/huntTicket.ts`. RLS on, no policy |
| What stops one going on sale, the verdict, the promise and the messages | `layers/trails/shared/utils/huntTicket.ts` (pure); the trail, the day and the daylight go through `huntBlockers()` |
| Settings, System → Planner (`rules.hunt-tickets`), off | `huntTicketRules.ts`; a hunt keeps its own (`hunt_ticket.rules`) |
| Putting one on sale, the list, calling it off | `layers/trails/server/utils/huntTicketData.ts` |
| The count, moving, refunding, telling | `huntTicketSettle.ts`; the job `hunts.tickets`, every five minutes (`server/plugins/huntTickets.ts`) |
| Back office | `system/hunts/tickets.vue` |

`on_sale` → at `decide_at`: `going`, or `moving` → `on_sale` (its second day, `if_short` now `refund`), or `refunding` → `refunded`.

| Route, all under `/api/admin/hunts/tickets` | Who |
| --- | --- |
| `GET /`, `POST /check` | sys-admins |
| `POST /`, `POST /:id/off` | sys-admins with two-step sign-in: both agree to refunds |

**Things to keep**

- **No amount is worked out here.** The price is the product's, through the quote engine; moving is `moveBooking()` with the price kept, refunding is `cancelBooking()` with `full_refund`. A unit test fails a payment, refund or booking written from this layer.
- **The count is made under the ticket's row, then the day's slots** (`lockSlotsAndKin()`), and closes the day in the same transaction. The bookings are listed after it commits: a row in `hunt_ticket_booking` takes its booking's lock, and a payment landing holds that while it waits for the slots.
- **The day closes with a closed date, and keeps its start time.** A product with no start times is on request for every day (`availabilityOn()`): taking the time away opened it to everyone.
- **The booking says whether it was done.** Each row is looked at again before it is acted on: already cancelled by us, or already on the second day, and it is only written down and told.
- **A row ends** as `done` or `raised`. It is `raised` only when the item is in `money_attention`, since `raiseAttention()` never says it failed. `finish()` waits for every row.
- **Tickets are counted from booking lines** in a booking that is paid for, so a deposit counts, and so does a group's quote, which took no places before #1355. Holds only say who is paying now.
- **The rest of the app asks `huntTicketGuard.ts`** before it changes a product's days, times, name or way of being sold, and `cancelBooking()` asks it whether all of it was promised back. A new route that writes `schedule_rule`, `schedule_exception` or `product` asks too.
- The switch stops new ones. One on sale is decided, on or off.

## Sponsors (#1114, D518)

| What | Where |
| --- | --- |
| Tables `sponsor`, `hunt_sponsor` (one on one hunt: places, money, report) | `server/database/schema/sponsor.ts`. RLS on, no policy |
| Its checks, the places, the report | `layers/trails/shared/utils/sponsor.ts` (pure): `sponsorProblems()` calls `brandProblems()` |
| Settings, System → Planner (`rules.hunt-sponsors`), off | `sponsorRules.ts` |
| Everything on the server | `layers/trails/server/utils/sponsorData.ts` |
| Back office | `system/hunts/sponsors.vue`; its name on the cards, `system/hunts/[id].vue` |

| Route, under `/api/admin/hunts` | Who |
| --- | --- |
| `GET`, `POST /sponsors`, `PUT /sponsors/:id`, `POST /sponsored`, `DELETE /sponsored/:id` | sys-admins |
| `POST /sponsors/:id/switch`, `POST /sponsored/:id/paid` | sys-admins with two-step sign-in |

**Things to keep**

- **A place shows a sponsor only through `sponsorOf()`**, which asks the switch, the sponsor's own and the places chosen. A new place goes in `SPONSOR_PLACES`, with `ready: false` until its screen has Josh's yes.
- **Nothing in the booking, payments or messaging layers may know a sponsor**: `sponsor.test.ts` reads their files.
- **`makeReports()` adds people up in the database.** It never reads a member, and runs before the plan's records are cleared.
- **Before a logo goes on a guest's page, serve it from our own address:** a link would give the sponsor's server each player's IP address. On the cards only the sys-admin who prints them opens it.

Checks: `tests/unit/trails/hunt-ticket.test.ts`, `sponsor.test.ts`; `scripts/hunt-ticket-check.mjs` (a stand-in Paystack; smoke test, money group).

## Ticket holders in the lobby (#1336, D524)

| What | Where |
| --- | --- |
| A place for each ticket: `hunt_player` with `booking_id` in place of `member_id`, its first name, its key's hash, the day and wording of 18 and over. `hunt.ticket_id` in place of `group_id` | `server/database/schema/hunt.ts` |
| Which team each booking is in, how many can still buy, the 18-and-over words, an open hunt's safety lines, a player's name, the link's shape | `layers/trails/shared/utils/huntSeats.ts` (pure) |
| The link, places following the tickets (`matchSeats()`), taking one, forgetting | `layers/trails/server/utils/huntEntry.ts` |
| Who is asking, for a plan's code or a booking's link | `layers/trails/server/utils/huntReader.ts` |
| Its page before anyone buys, a booking's card, asking for the money back | `layers/trails/server/utils/huntCard.ts` |
| Screens | `HuntOnSale` on `/experiences/<slug>`, `HuntTicketCard` on `/booking/<code>`, `HuntJoin` and `HuntLobby` on `/hunt/<the booking's link>`, `HuntThanks`, `HuntDots` |

| Route | Who |
| --- | --- |
| `GET /api/hunt-tickets?product=` | anyone: the hunt on sale as a product, or null |
| `GET /api/hunt-tickets/:code?token=`, `POST …/back` | the booking's own token |
| `POST /api/admin/hunts/tickets/:id/keep` | a sys-admin with two-step sign-in: a booking that asked for its money back keeps its ticket |
| `GET /api/hunts/:link` | anyone with the link: `{ entry }`, or the hunt with a key in `x-group-member` |
| `POST /api/hunts/:link/join` | anyone with the link, while a ticket is free, with the yes to 18 or over |

**Things to keep**

- **A key is written in one place,** `takeSeat()`, in the same update as the yes; the table refuses one without the other.
- **`matchSeats()` never runs while a day's places are locked:** a row in `hunt_player` takes its booking's lock, which a payment landing holds while it waits for them. `openHunt()` calls it after its transaction, and the job does it again every five minutes.
- **Tickets are counted as the cutoff counts them** (`ticketCounts()` and `holders()` read the same statuses). Change one and change the other.
- **`huntView()` gives names for the asker's own team alone** in an open hunt; `here` and `coming` are numbers for the rest.
- **Once it is open the day stays as it is:** `keepHuntDay()` refuses opening a day whose hunt is open, since that would lift the most it takes.
- **Lock order: the ticket, its hunt, bookings, the day's places.** `callOffTicket()` stops the hunt before it closes the day for this.
- **`capDay()` writes places, not players:** tickets that took no place of the day (a quote paid before #1355) come off first.
- **`movedAlong` (`huntTicketGuard.ts`) says who has D517's promise after a move,** for the card, the button and `promisedInFull()` alike.
- Asking for money back writes `asked_back_at` and the item for a person in one transaction, and refunds nothing.

Checks: `tests/unit/trails/hunt-seats.test.ts`; `scripts/hunt-holders-check.mjs` (the server) and `scripts/hunt-holders-flow-check.mjs` (a phone in a real browser), both in the smoke test.

## A clip, and its count (#1337, D526)

- `HuntFilm.vue` is the camera in a hunt: `trailSensors.ts` opens it, `trailRecorder.ts` records with no pins and the hunt's own frame, `TrailClip.vue` (`hunt`) shares or saves. Loaded on the first tap; the camera is off when it closes, when the page is hidden, and once there is a clip.
- `TrailClip` says `shared` once for a clip, when the phone says the share went. The page then calls `POST /api/hunts/:code/clip`: no body, 204, `hunt.clips_shared` plus one (`countClip()`). No event, no line in the access log (`leftOutOfLog()`), no new `version`, and `updated_at` is kept: each would say when somebody shared.
- `clips_shared` starts at 0 when a hunt is opened. Null is a hunt from before this: "not counted", never 0.
- A sponsor's report is made once, but `withClips()` puts today's count in as it is read, only where its other numbers are given.

Checks: `trail-privacy.test.ts`, `sponsor.test.ts`; `hunt-holders-check.mjs`, `hunt-ticket-check.mjs` and, filming with a stand-in camera, `hunt-flow-check.mjs`.

## A sponsor's invoice and its money (#1338, D526)

- `sponsor_invoice` (`server/database/schema/sponsor.ts`), `sponsorInvoice.ts` (pure: the series, who it is made out to, the PDF's lines through `brandInvoiceLines()`, the months) and `sponsorInvoices.ts` (raise, void, the document).
- **There is no "paid" on an invoice:** `hunt_sponsor.received_on` says it, written by `sponsorPaid()`. A partial unique index lets one stand for each hunt.
- **Lock order:** the sponsored hunt's row, then the series' advisory lock.
- `sponsorsPaid()` in `layers/rules/server/measures/money.ts` gives R4 the money without its taxes; `measures-check.mjs` holds it to a sum done by hand.
- **A late text never says what is no longer true:** `sweepCovers()` looks at the ticket before it covers a `hunt_ticket` message.
- `writeTo()` offers `hunt_news` first, with `ticketNews().line`. Off, unapproved or refused, the text goes.

| Route | Who |
| --- | --- |
| `PUT /api/admin/hunts/sponsors/:id/billing` | a sys-admin with two-step sign-in |
| `POST /api/admin/hunts/sponsored/:id/invoices`, `POST …/invoices/void` | the same |
| `GET /api/admin/hunts/sponsored/:id/invoices/:number` | a sys-admin; each download is an event (`looks.ts`) |

Checks: `tests/unit/trails/sponsor-invoice.test.ts`; `hunt-ticket-check.mjs`, `measures-check.mjs`.
