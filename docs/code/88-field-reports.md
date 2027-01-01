# 88 Field reports, and a scout's day out

Decisions D495 and D496 (#1108), and D540 (#1328). Everything is in `layers/field/`, in files that start with `fieldReport`, `checkIn`, `FieldReport` or `CheckIn`; the tables are in `server/database/schema/fieldReports.ts`. The scout's side is part of scout mode ([74](74-scouts.md)), the calls are trip days' ([82](82-trip-days.md)). Manual: [43 Scouts](../manual/43-scouts.md) and [82 Trip days](../manual/82-trip-days.md#from-the-field). Test plan: `docs/test-plans/scouts.md`, D and E.

| File | What it is |
| --- | --- |
| `shared/utils/fieldReports.ts` | Pure: the kinds, what a report must have, its clock, what each state says, the issue |
| `shared/utils/checkIns.ts` | Pure: what a check-in must have, the time back, when it is missed |
| `shared/utils/fieldReportRules.ts` | The settings, and who has which kind |
| `server/utils/fieldReports.ts` | A report: sent, told, late, answered, closed, made an issue; what the phone keeps (`fieldHome()`); the desk (`fieldDesk()`) |
| `server/utils/checkIns.ts` | In, out, missed, and said to be safe |
| `server/utils/fieldReportCalls.ts` | Calling whoever is on duty, and what trip days asks to know if anyone is still needed |
| `shared/utils/fieldReportGroups.ts` | Pure: the week in groups: what the Supply desk is given, and what is kept of its answer |
| `server/utils/fieldReportWeek.ts` | The sorting: Monday's, one asked for, what the page shows, read, and its end |
| `server/utils/fieldReportOwnersNow.ts` | Whose each kind is, and their address |
| `server/utils/fieldReportPhotos.ts` | The photo, and what goes each night |
| `server/utils/fieldReportJobs.ts`, `server/plugins/fieldReports.ts` | The queue `field.reports`, and `field.reports-tidy` at 04:19 |

## A report's life

```
phone ──▶ field_report ──tell──▶ safety, or urgent and duty's: a call (startCall)
             │                    else: one email to whoever has the kind
             └──late, at due_at──▶ nobody has it: "right now" → a call; the rest → one email more
answered: I've got it on the page, or the call taken ──▶ closed, with a note (safety: always)
```

- **`tell` and `late` are kept in the transaction that keeps the report,** so a server that stops still calls somebody when it is back. A job that finds the report answered does nothing.
- **`paged_at` is set before a call starts.** It is what lets somebody on duty read a kind that isn't duty's.
- **`due_at` is worked out once,** from when the report arrived and the settings then.
- **`late` puts right what a stopped server left:** marked as called with no call kept, it starts one; the call taken and the report not told, it is answered.
- **Closing answers it first,** so the first to act has it.

## The phone

Four kinds of thing in the queue: `report`, `report-photo`, `check-in`, `check-out` (`phoneQueue.ts`). `prospect` on them is the report's or the check-in's own id.

- **`goesFirst()`** puts reports and check-ins before everything else, and `turn()` a safety report before those. A day's most of the others never holds one up.
- **`sendFirst()`** (`useScoutPhone.ts`) sends them without waiting for a send already on its way: each can arrive twice and be kept once, so it needs no lock.
- **The server's answer to all four is `FieldHome`,** the whole of what the phone keeps, put in `home.field` in the same step that takes the thing off the queue.
- **`fieldWithWaiting()`** is the field with what is still on the phone. `leaving` is the check-in we still go by though the phone has a check-out, or a newer check-in, that hasn't gone.
- **`unheard`** (`useScoutPhone.ts`) is every safety report still on the phone, refused ones too, shown with the numbers to ring when the scout is signed out or no longer one. The numbers are in `localStorage` as well, since the rest of what the phone kept is dropped then.
- `public/scout/sw.js` has its own copy of the same rules; `phone-queue.test.ts` runs both.

**Never let a screen say that somebody was called, or knows, while the thing is still on the phone.**

## Check-ins that arrive out of order

A check-in ends the open one only if it was made after it (`in_at`, by the phone). An older one that arrives late, from another phone or after a failed try, is kept as over already: otherwise its own check-out would then leave a scout who is out with nobody looking for them. `byOurClock()` corrects a phone whose clock is wrong: the time back moves with the time in.

## Calls

`duty_call.kind` is `field_report` (subject `report:<id>`) or `check_out` (`checkin:<id>`). The field layer calls `startCall()` and `endCalls()`; trip days asks `reportUnanswered()` and `scoutStillOut()` whether a call is still needed, and tells `answerReport()` when one is taken. Taking a call about a scout doesn't end their check-in: somebody has to say they are safe.

A call's words have the scout's first name and a time. What was typed, and where they went, are on the page only: a call is kept longer than either.

## The week in groups (#1328)

`sortWeek()` runs in the queue `field.reports-week`, Mondays at 04:43 for Monday to Sunday, or when a sys-admin asks, for the seven days to then.

- **`KINDS_SORTED`** is what a model may read: `partner` and `site`. Add a kind only with a decision (D540).
- **`reportLines()`** is all the desk gets: one line a report, so a note can't pass for another report, with the names we know taken out (`withoutNames()`, `layers/shared/shared/utils/knownNames.ts`). Its test set asks with the same function.
- **`readGroups()`** holds the answer to the reports: a number it wasn't given goes, one used twice stays in its first group, and one it put nowhere is in `left`. `headingOf()` is what a heading may say.
- **Kept:** `platform_setting`, `field-reports.week@<organisation id>`: `SortKept`, ids and headings. The page reads each report as it is now, so one cleared since shows nothing. `dropOldSorting()` deletes it after 28 days, in the nightly tidy.
- **Never put a word a scout typed in it,** or it would outlive the report's own.

## Who may do what

| Route | Who |
| --- | --- |
| `POST /api/scout/:slug/reports`, `…/reports/:id/photo`, `POST …/check-ins`, `…/check-ins/:id/out` | scouts, their own |
| `GET /api/trip-days/field`, `GET …/reports/:id/photo`, `POST …/reports/:id/take`, `…/close` | on duty, what `mayRead()` lets them; sys-admins, all |
| `POST /api/trip-days/field/check-ins/:id/safe` | on duty |
| `POST /api/trip-days/field/reports/:id/issue` | sys-admins |
| `POST /api/trip-days/field/sorting` | sys-admins: `{ do: 'sort' }` (202), or `{ do: 'read', madeAt }` for the one they were shown |
| `GET`, `PUT /api/admin/scouts/report-owners` | sys-admins; to change, two-step sign-in |

Refusals to the phone carry `data.reason`: `off`, `check`, `id`, `day`.

## What is kept

`tidyFieldReports()` counts from `created_at`, our own clock. After `locationDays`: the pin on a report, and a check-in's pin, words and number, once it is over. After `wordsMonths` from closing: the note, the closing note and the photo; `cleared_at` says so. A photo's copy goes by a job (`drop-photo`), tried for about two days, and never while its report has it.

**A new column that says where somebody was, or holds what they typed, is added to `tidyFieldReports()`.**

## Checks

`tests/unit/field/field-reports.test.ts`, `field-report-groups.test.ts`, `check-ins.test.ts`, `phone-queue.test.ts`; "field reports" in `one-way-doors.test.ts`; `scripts/field-report-check.mjs` on its own server (off, each way in, each kind to its person, a safety report called at once and by a taken call answered, late, closing refused, the issue, a missed check-out, what goes when its time is up, no word in a log); `scripts/lib/field-phone.mjs`, part of `scripts/offline-check.mjs` (`--only=field` alone: a report and a check-in with no signal, before the photos that waited longer, in a real browser). `scripts/field-week-check.mjs` with a stand-in model (smoke, company group): what reaches it and what never does, the groups, an answer that is no use, Monday to Sunday, its end, and the page with axe.
