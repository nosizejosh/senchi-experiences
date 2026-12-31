# 83 Corrective actions: a failure, until it is shown not to come back

Decisions D478 and D479 (#1126), epic #1085. The clocks are R37's limits ([71](71-rulebook.md)); what the control room shows of them is in [75](75-control-room.md). Everything is in `layers/rules/`, in files that start with `correctiveAction`.

| File | What it is |
| --- | --- |
| `shared/utils/correctiveAction.ts` | Pure: the kinds, steps, causes and lasting things; the clocks; when a rule was over its limit too long or too often; what typed words may not hold; the settings |
| `server/utils/correctiveActionOpen.ts` | `openCorrectiveAction()`: the one way in |
| `server/utils/correctiveActionSources.ts` | What fires: one function for each kind, reading the tables where the failure is kept |
| `server/utils/correctiveActionScan.ts` | The security scan's issues on GitHub |
| `server/utils/correctiveActionLook.ts` | The hourly look: open, check, review causes, tell |
| `server/utils/correctiveActions.ts` | The steps, closing, the owner's answer, and what the page reads |
| `server/utils/correctiveActionMeasure.ts` | R37's measure, its rows and its line on the control room |
| `server/database/schema/correctiveActions.ts` | The five tables |

## How one goes

`contain` → `cause` → `correct` → `prevent` → `check` → `held`. The first four are done by a person, in order (`takeStep()`). `prevent` closes it. `void` is what never happened: a test booking's rating, or money Paystack refused to send. In a later round the record goes back to `check` as it had closed (`asItClosed()`), with a `void` line in its history.

- **Coming back** is the same row with `round` one higher and the round's columns empty. The earlier round is in `corrective_action_event`, which is never edited.
- **`corrective_action_closed_check`** is the rule of the whole table: `check` and `held` need every step's time, a cause, and something lasting by name.
- **`dueAt()`** gives a step's end from R37's limits as they are now. A check is due by R37's day from opening, or a day after it could first be made when the record closed late.

## Open one from somewhere new

Call `openCorrectiveAction({ key, kind, title, subjects, bookingCode, on, facts })` and nothing else. It decides whether the failure is a new record, one more for an open one, one from before the fix, or a fix that didn't hold.

- **`key`** names the one thing that fired (`rating:<id>`). A unique index makes it count once, so call it as often as you like.
- **`subjects`** say what it is about (`partner:<id>`, `product:<id>`, `rule:R5`, `entry:<id>`, `finding:<mark>`). None: it can never be told to have happened again, and its owner is asked.
- **`title`** is ours: no guest, nothing typed.
- **`on`** is the day it happened, not the day it was seen.

A kind that fires by itself is a function in `correctiveActionSources.ts` and a line in `lookForFailures()` named by its kind: when it fails, none of that kind is checked that hour. Read a setting through `setThen()`, as it was when the thing happened. In its SQL, give every column its table: `fresh()` is a subquery, and a bare `id` there is its own. If something can show that a fix held, add it to `sinceClosed()`; otherwise mark the kind `asks`.

## The look

`rules.corrective-actions`, 57 minutes past each hour, after the measures and the playbooks, and at once when a guest saves a low rating (`afterRating()`, #1098). Doing it twice changes nothing. A source that fails is named in the log and the others go on.

- **The rules' colours and GitHub** are read about every four hours, since both are large answers (D465). `corrective_rule_day` keeps each rule's worst colour of the day. Red stays red that day, and a day nobody could say about neither starts, breaks nor adds to a run. `rulesInTrouble()` reads every red day there is, not a window of them: a run cut off by a window would begin on another day each day, and fire each day.
- **`corrective_look.started_at`** is when the app began. Nothing from before it opens a record.
- **GitHub** is asked for issues labelled `security-scan`, and only the marks at their end are read. An issue closed as **not planned** is no danger and opens nothing. The repository is public, so no key is needed; the Test Lab's is sent when it is there. When it can't be read, the page says so.
- **Telling** goes through `tellTeam()`, so the outbox and its allowlist hold (D88). `told` keeps the last news of a record, so each goes once.

## Routes

All sys-admins only, under `/api/admin/corrective-actions`.

| Route | What |
| --- | --- |
| `GET /`, `GET /:id` | The records; one with all that happened, and what may be chosen to close it |
| `POST /:id/step` | The step it is at |
| `POST /:id/check` | It held, or it came back |
| `POST /reviews/:id/done` | Records with one cause were looked at together |
| `POST /look` | Look now, at everything: 202 with the job |
| `GET`, `POST /answers` | The concierge's answers marked wrong in one saved chat |
| `GET`, `PUT /owners` | Who has which kind (two-step sign-in) |

What opens one is the settings group `rules.corrective-actions`, on the settings' own route. A scout's pack that fails its test is the exception: `failedOpens`, in `rules.pack-checks` (D490).

## Checks

`tests/unit/rules/corrective-actions.test.ts` (clocks, runs of red days, names, the scan's marks, the chargeback's notice, the lists against the database's); `scripts/corrective-actions-check.mjs` on the running server with a stand-in Paystack and GitHub (each kind once, the steps, closing refused, coming back, what shows that it held, R37, no guest in any answer). It needs `NUXT_GITHUB_API_URL` on localhost.
