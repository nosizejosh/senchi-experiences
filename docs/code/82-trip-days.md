# 82 Trip days: the board, the duty roster, calls and drivers

Decisions D474 and D475 (#1112). Everything is in `layers/tripdays/`; the manual page is [82 Trip days](../manual/82-trip-days.md), the test plan `docs/test-plans/trip-days.md`. What starts a chase or a call is a playbook ([76](76-playbooks.md)); its times are R26's and R27's ([71](71-rulebook.md)).

| File | What it is |
| --- | --- |
| `server/utils/dayStops.ts` | `dayStop()`, `dayStops()`: a stop with who runs it, its number and its answer; `isPickup()`, `waitsForAnswer()`, the planned times |
| `server/utils/chasers.ts` | What the playbooks do: `chaseNow()`, `callAbout()`, their `…Ready()`, and `chaseByHand()` |
| `server/utils/dutyCalls.ts` | `startCall()`, `callNext()`, `takeCall()`, `endCalls()` |
| `server/utils/dutyRoster.ts` | Who is on (`onDuty()`), who may open the board (`requireDuty()`), saving it |
| `server/utils/tripDrivers.ts` | A pick-up's driver, telling the guest, R27's list (`driversWaiting()`) |
| `server/utils/pickupAccess.ts` | Whose pick-ups a business says the driver of |
| `server/utils/standIns.ts` | `standInsFor()`: who could stand in for a stop |
| `server/utils/followUps.ts` | `next()`: the one queue, `tripdays.next`, for what comes later |
| `server/utils/tripDayBoard.ts` | The board, and a guest's number |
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

To call about something new, add a kind to the table's check and to `isNeeded`, which says whether it still needs anyone. The call ends by itself when that says no.

## Drivers

`trip_driver` has one row for a pick-up, with a `version` that goes up when anything changes, and `told_version`. The guest has the driver when the two are equal and `told_for` is the stop's day (`withTheGuest()`): the booking layer moves a trip without knowing of drivers. `tellMovedDrivers()` finds those once a night. `driversOf()` reads one as not told when WhatsApp said later that it didn't arrive and nothing stood in for it: always read a driver through it. `saveDriver()` keeps the change and the job that tells the guest in one transaction: for now if the trip is today or tomorrow, else for R27's evening time the day before. Rows go 30 days after the trip by default (`tripdays.tidy`, 03:23).

## Who could stand in

The same host's, the same kind, on sale, **tried in person**, run by somebody else, and with room that day for as many people (the quote engine's own count). The nearest time first. Nothing is held: a person rings.

## Routes

| Route | Who | What |
| --- | --- | --- |
| `GET /api/trip-days` | on duty | The board: first names, no guest's number |
| `GET /api/trip-days/bookings/:code/contact` | on duty | A guest's name and number, for a trip from yesterday to tomorrow. Written down in the event log |
| `GET /api/trip-days/stops/:id/stand-ins` | on duty | Who could stand in |
| `POST /api/trip-days/stops/:id/ask` | on duty | Ask the partner, or who is driving, again: `{ what }` |
| `PUT /api/trip-days/stops/:id/driver`, `POST …/driver-told` | on duty | Who is driving; the guest was told by phone |
| `POST /api/trip-days/calls/:id/take` | on duty | I've got it |
| `GET /api/trip-days/roster` | on duty | Who is on; numbers only for a sys-admin |
| `PUT /api/trip-days/roster`, `PUT …/roster/days/:date` | sys-admin, two-step | Change it |
| `GET`, `PUT /api/admin/rules/trip_days` | sys-admin | The settings |
| `GET /api/partner/:slug/drivers`, `PUT …/drivers/:id` | a partner, or a host; owners and admins write | A partner's own pick-ups; a host's own, and those of partners with no login |

**On duty** is a sys-admin, or a member of 82Brands' team on the roster, read from the database each time. `/api/trip-days/` is a staff route in `traceContext.ts`: without that, who looked isn't known and nothing is written down.

## Checks

`tests/unit/tripdays/`, "trip days" in `one-way-doors.test.ts`, `tests/unit/rules/playbooks.test.ts`; `scripts/trip-days-check.mjs` on its own server, once with WhatsApp off and once on (each way in, the roster, one chase a breach, undo, an answer in between, calls in turn, two people at once, nobody, drivers, a guest's number written down, no number in a log).
