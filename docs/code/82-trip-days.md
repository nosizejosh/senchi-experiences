# 82 Trip days: the board, the duty roster, calls, drivers and incidents

Decisions D474 and D475 (#1112), D476 and D477 (#1113). Everything is in `layers/tripdays/`; the manual page is [82 Trip days](../manual/82-trip-days.md), the test plan `docs/test-plans/trip-days.md`. What starts a chase or a call is a playbook ([76](76-playbooks.md)); its times are R26's and R27's ([71](71-rulebook.md)).

| File | What it is |
| --- | --- |
| `server/utils/dayStops.ts` | `dayStop()`, `dayStops()`: a stop with who runs it, its number and its answer; `isPickup()`, `waitsForAnswer()`, the planned times |
| `server/utils/chasers.ts` | What the playbooks do: `chaseNow()`, `callAbout()`, their `…Ready()`, and `chaseByHand()` |
| `server/utils/dutyCalls.ts` | `startCall()`, `callNext()`, `takeCall()`, `endCalls()` |
| `server/utils/dutyRoster.ts` | Who is on (`onDuty()`), who may open the board (`requireDuty()`), saving it |
| `server/utils/driverRead.ts` | Reading a pick-up's driver (`driversOf()`); the booking layer imports only this |
| `server/utils/tripDrivers.ts` | A pick-up's driver, telling the guest, R27's list (`driversWaiting()`) |
| `server/utils/pickupAccess.ts` | Whose pick-ups a business says the driver of |
| `server/utils/standIns.ts` | `standInsFor()`: who could stand in for a stop |
| `server/utils/incidents.ts` | An incident: opening, answering, steps, notes, a message, a refund asked for, closing; `incidentLog()` |
| `server/utils/incidentCalls.ts` | Calling whoever is on duty about one |
| `server/utils/remedies.ts` | What the guest can have, from the booking's own previews |
| `server/utils/runbookStore.ts` | The runbooks and emergency numbers, every version |
| `server/utils/followUps.ts` | `next()`: the one queue, `tripdays.next`, for what comes later |
| `server/utils/tripDayBoard.ts` | The board, and a guest's number |
| `app/composables/useLastGood.ts` | What a page last had, when a refresh gets no answer |
| `shared/utils/` | Pure: settings, the order people are called in, every word sent, what a trip needs |

## How a stop is chased

1. The hourly look asks for one more look at 18:00 (`lookAtTheirTimes()` in the playbooks' `run.ts`), and works out `stops_confirmed_by` as it looks. Each stop with no answer is a part, `stop:<line id>`.
2. `stops-chase` starts a run for it. `chaseNow()` sends, and asks for the next one an hour later with the run's id in the job.
3. That job reads the run and the stop again first. Undone, over, answered or cancelled: it sends nothing and asks for no more.
4. At 20:00 `stops-call` starts a run of its own, and `startCall()` a call.

A driver is the same with `driver_details_by`. A part `early:<line id>` is tomorrow's pick-up before R27's 08:00. A part `late:<line id>` is today's, in both measures: a stop with no yes on its own day, or a pick-up before 08:00. It has no time of day to wait for, so a run goes on past midnight.

`chaseReady()` says no within `chaseMinutes` of the first ask; the run is then `nothing` and looked at again each hour. At night `chaseNow()` puts the same number off until morning.

**A message goes once.** Each has a row in `message_log` named by the stop, its time, the run and the number of the chase, so a job that runs twice sends once, and a new breach may ask again.

## Calls

`duty_call` is the state: `calling`, `taken`, `nobody` or `over`. The people, the wait and the rounds are copied onto it as it starts. Step n is taken under the row's lock together with the job for step n + 1. `run_id` is the playbook's run, unique, so a run taken up again after a stop calls nobody twice.

To call about something new, add a kind to the table's check (dropped and put back wider, so the pull request needs Josh's `destructive-migration-approved`) and to `isNeeded`, which says whether it still needs anyone. The call ends by itself when that says no. Scouts' reports and scouts who aren't back came that way ([88](88-field-reports.md)); the page for them, `/trip-days/field`, is in `layers/field/` behind this layer's guard.

## Drivers

`trip_driver` has one row for a pick-up, with a `version` that goes up when anything changes, and `told_version`. The guest has the driver when the two are equal and `told_for` is the stop's day (`withTheGuest()`): the booking layer moves a trip without knowing of drivers. `tellMovedDrivers()` finds those once a night. `driversOf()` reads one as not told when WhatsApp said later that it didn't arrive and nothing stood in for it: always read a driver through it. With **Guests see their driver's own number** on (`live_day.drivers`, off as shipped; #1289), `liveStops(…, { driversAt })` gives a pick-up its driver once its two hours have come: the booking page's Now card and the `trip_today` message name them, number and car, and fall back to the partner's number. The family link never gets them, and a row the tidy has cleared is gone from both. `trace('tripdays.driver_in_morning')` records which line the message named, once a channel has it. A morning message names one driver: with two airport arrivals on lines of their own, the one for the first arrival's time, else the partner's number; each line's Now card shows its own. `saveDriver()` keeps the change and the job that tells the guest in one transaction: for two hours before the pick-up (`tellTimes()`, D533), or for now when that has gone. A row can also come from a car chosen from its owner's list (`syncDriver()`, [98](98-ride-prices.md#which-car-is-coming)): then the message names every car, and the row is there only while each of the ride's cars is chosen. Rows go 30 days after the trip by default (`tripdays.tidy`, 03:23).

## Incidents

`trip_incident` is one kind of trouble at one stop, one open at a time (a unique index). It keeps the runbook's steps and message as they were that minute. Everything done is a row in `trip_incident_event`, written once, and `trace('incident.…')` without its words.

- **First response (R28)** is `told_at` to `answered_at`. Taking it, taking its call or ticking a step answers it. `incident_first_response` has the slowest of those told or taken today and `incident:<id>` for each nobody has taken, in minutes. `toldEarlier()` puts the first time right. Opening one unanswered, or reporting it again while nobody has it, calls whoever is on duty at once and asks the playbooks for a look when R28's time is up.
- **`messageGuest()`** and **`askRefund()`** take a `key` from the page: the event's own id. The same press again finds its row and sends or asks nothing twice; with other words or another amount it is a 409.
- **`askRefund()`** works out what is left under the booking's lock and keeps each payment's part (`facts.parts`) before asking for the first, so a second person's ask counts it (`roomToRefund()`), and a press after a refusal goes on with the parts not asked for. An ask the server lost on the way stops counting after `ASKING_MS`.
- **Medical** is drawn from what the board already has (`board.emergency`, a stop's `at`), so no request stands between the tap and the numbers. Both pages keep what they last had when a refresh fails (`useLastGood()`), and `TripTrouble` writes it down by itself when the phone is online again.
- **Words** go the night after a guest is forgotten (`tidyIncidents()`). The kind, the stop, the times and whose doing it was stay.
- **The guest's own (#1292, D519),** with `TRIP_DAY_RULES.guestData` on (it is off): `incidentGuestData.ts` puts the incidents on the bookings they made, with what was typed, in their copy (`exportGuest()`), and `forgetGuest()` and the retention job clear the words in the same transaction (`forgetIncidentWords()`, one `incident.words_cleared` with a count). Both take the incidents' rows first (`lockIncidentsOf()`): an incident's own steps lock the incident, then the booking. With it on, nothing typed afterwards is kept either: a note or message is refused, a close keeps no words, and a refund's typed reason isn't written down. The night's tidy stays as the backstop.
- **`incidentLog({ since, partnerId })`** is for whatever learns from it: no words, no guest. The control room lists incidents beside a partner's refunds (R5) and a stop's ratings (R19). Closing one opens a corrective action through `openCorrectiveAction()`, once by its key, about whoever's doing it was; `tidyIncidents()` opens one for an incident still open after a day.

**Amounts:** `remediesFor()` calls `previewCancel()` for the guest's own terms and for everything back, `changeOffers()` for the weather, and `paidForStop()` (the terms' own sum, with nothing given back) for one stop, less what was asked for it already, and `moveRefusal()` before it offers another day. It changes nothing. What the terms allow is done on the booking's page; more goes through `askAsPerson('refund')`, one request for each payment it would come from.

**Add a kind of trouble:** a key in `INCIDENT_KINDS`, its first runbook, and the three database checks that name the kinds. **A step's extra** is a key in `STEP_OPENS`, drawn on the incident's page.

**The runbooks** begin in code (`FIRST_RUNBOOKS`, `FIRST_EMERGENCY`) as version 0. An edit is a new row in `runbook_version`; no code changes or deletes one.

## Who could stand in

The same host's, the same kind, on sale, **tried in person**, run by somebody else, and with room that day for as many people (the quote engine's own count). The nearest time first. Nothing is held: a person rings.

## Routes

| Route | Who | What |
| --- | --- | --- |
| `GET /api/trip-days` | on duty | The board: first names, no guest's number |
| `GET /api/trip-days/bookings/:code/contact` | on duty | A guest's name and number, from the day before the trip to the day after, or while an incident on it is open, cancelled or not. Written down in the event log |
| `GET /api/trip-days/stops/:id/stand-ins` | on duty | Who could stand in |
| `POST /api/trip-days/stops/:id/ask` | on duty | Ask the partner, or who is driving, again: `{ what }` |
| `PUT /api/trip-days/stops/:id/driver`, `POST …/driver-told` | on duty | Who is driving; the guest was told by phone |
| `POST /api/trip-days/calls/:id/take` | on duty | I've got it |
| `GET`, `POST /api/trip-days/incidents` | on duty | The list; write one down |
| `GET /api/trip-days/incidents/:id`, `POST …/take`, `/told`, `/steps`, `/note`, `/message`, `/refund`, `/close`, `/reopen` | on duty | One incident, and what is done about it |
| `GET /api/trip-days/runbooks/:kind` | on duty | A runbook, or `emergency`, with every version |
| `PUT /api/trip-days/runbooks/:kind` | sys-admin, two-step | The next version; 409 when somebody saved one since |
| `GET /api/trip-days/roster` | on duty | Who is on; numbers only for a sys-admin |
| `PUT /api/trip-days/roster`, `PUT …/roster/days/:date` | sys-admin, two-step | Change it |
| `GET`, `PUT /api/admin/rules/trip_days` | sys-admin | The settings |
| `GET /api/partner/:slug/drivers`, `PUT …/drivers/:id` | a partner, or a host; owners and admins write | A partner's own pick-ups; a host's own, and those of partners with no login |

**On duty** is a sys-admin, or a member of 82Brands' team on the roster, read from the database each time. `/api/trip-days/` is a staff route in `traceContext.ts`: without that, who looked isn't known and nothing is written down.

## Checks

`tests/unit/tripdays/`, "trip days" in `one-way-doors.test.ts`, `tests/unit/rules/playbooks.test.ts`; `scripts/trip-days-check.mjs` on its own server, once with WhatsApp off and once on (each way in, the roster, one chase a breach, undo, an answer in between, calls in turn, two people at once, nobody, drivers, a guest's number written down, no number in a log).

Incidents: `tests/unit/tripdays/runbooks.test.ts`, "an incident moves no money" in `one-way-doors.test.ts`; `scripts/incident-check.mjs` on its own server (each way in, versions, the emergency screen with no signal for longer than a refresh, yesterday's trips and stays still going on, R28 to the minute, amounts against the booking's own preview, two presses at once, two people after the same money, a part refused and pressed again, friends who paid in shares, a company's account, an approval, corrective actions, a forgotten guest, axe at both widths).

## The guest's own gate (#1307, D484)

The Drivers page says when a guest pinned one, and whether it opens yet; it never holds the pin or the link. `POST /api/partner/:slug/drivers/:id/gate` gives the link to the owners and admins who say who drives, and writes `gate.given` first. `docs/code/85-gates.md`.
