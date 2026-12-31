# 75 The control room: each rule's number against its limit, and the risk register

Decisions D446 (#1088), D447 and D448 (#1125), epic #1085. System → Control room reads the measures' series and the rulebook ([71](71-rulebook.md)) and judges one against the other. It works no measure out, so what it shows is what the rules test. Sys-admins only.

| What | Where |
| --- | --- |
| The colours, the gates, the stop rules, the week's dates: pure | `layers/rules/shared/utils/controlRoom.ts` |
| Reading the series, the limits, the caps, trends and tasks | `layers/rules/server/utils/controlRoom.ts` |
| The bookings, stops, entries or accounts behind a figure | `layers/rules/server/utils/controlRoomBehind.ts` |
| The page and its parts | `layers/rules/app/pages/admin/[tenant_slug]/system/control-room.vue`, `app/components/ControlRoom*.vue`, `Risk*.vue` |
| Risks and papers: what may be typed, colours, when one is due, the plan's sixteen: pure | `layers/rules/shared/utils/riskRegister.ts` |
| Reading and changing them, the tasks | `layers/rules/server/utils/riskRegister.ts`; the job, `server/plugins/riskTasks.ts` |
| R38's measure | `layers/rules/server/utils/riskMeasure.ts` |

## Routes

| Route | Gives |
| --- | --- |
| `GET /api/admin/control-room` | Everything the page shows |
| `GET /api/admin/control-room/behind?measure&part&day` | The rows one figure came from, with their sums. `measure=sales` is this month's sales so far |
| `GET /api/admin/control-room/week?day` | The last week that had ended by `day`: each rule's state then and the week before, what changed, what to do about each red, gates, stops, sales, AI desks |
| `POST /api/admin/risks`, `PATCH …/:id`, `POST …/:id/review`, `POST …/:id/close` | Add, change, review, close or open again. `GET …/:id` is its history |
| `POST /api/admin/risk-papers`, `PATCH …/:id`, `POST …/:id/close` | The same for a paper. `GET …/:id` is its history |

The ops API (#1092) calls `controlRoomWeek()` for the last one. All answer 401 signed out and 403 to anyone but a sys-admin.

## Judge a rule

`CONTROL_JUDGES` has one entry a rule. When a rule's measure stops waiting (its `waits` goes), add its entry: `control-room.test.ts` fails a measured rule without one, and one whose measure has nothing in `SOURCES`. R23's lines are the gaps alone: the share, then one line for each open area and kind short of enough, named by `namesOf()`; a count at its least is enough, not close (#1298).

- `held(part, { label, limit }, near, 'most' | 'least')` gives a line its state. A limit of null is "Not set" and only watched. `atIsOver` when reaching the limit is already past it.
- The worst line is the rule's colour, its tile's number and its trend. `ruleControl()` puts a line nobody can say about (`cantSay`) before the ones inside.
- `trend` names the part to draw while no line has a number.
- `further` is a second line past the first (R1's floor), named once it is crossed. `whose()` names the partner or company a whole is the largest of.
- `cantSay` is a figure somebody has to enter; `unbuilt` a part of the rule nothing measures yet.
- **Never return green for null.** `bare()` gives watched or no number, with why.

## What is behind a figure

`SOURCES` has one function a measure. Use the dates the measure uses, from the same function in `sums.ts`, and give the sums over every row, not over the hundred listed. `scripts/control-room-check.mjs` holds them to the measure's `top` and `bottom`: change what a measure counts and change its source. `reachable()` then takes off links the reader can't open.

## Tasks and approvals

`controlRoomTasks()` answers by rule id: `{ label, to }`, `to` being the part after `/system/`. The playbooks and the approvals inbox add theirs there. R29's is how many guests wait for an answer ([87](87-review-replies.md)). R37's is the corrective actions open, late and come back ([83](83-corrective-actions.md)). Nothing else on the page changes.

## The risk register

Four tables, 82Brands' own (`server/database/schema/risks.ts`). Nothing is deleted from them.

- **A change** goes through `changeRisk()`, `reviewRisk()`, `closeRisk()` and their paper twins. Each holds the row, checks the version read (`basedOn`, 409), writes `risk_change` and traces in one transaction, then `follow()` puts the tasks and R38 right at once.
- **When something is due** is `reviewDue()` and `paperDue()` in `layers/rules/shared/utils/riskDates.ts`, by R38's limits; `paperNotice()` shortens it for a paper that comes round often. The task opener, the page and R38's judge all use the same days; `risk-register.test.ts` holds them together.
- **A risk's colour** is `riskState()` over its warning rules' colours, the same ones the tiles show.
- **To add a risk to the plan's,** give it a `seed` of its own in `RISK_SEEDS`: the job adds it once. Never reuse a seed. Changing one already loaded changes nothing in a database that has it.
- **The job** (`rules.risk-tasks`, 06:47 and at start) loads what is missing and opens and ends tasks. Running it again changes nothing.

## Settings

`rules.control-room`, changed on the page (two-step sign-in, a reason): how close is amber, how long a trend is, how old a number may be (one worked out each morning, and one read each hour), when a stop date is close, the day the week ends on. No limit is here.

## Checks

`tests/unit/rules/control-room.test.ts` (every colour); `scripts/control-room-check.mjs` on the running server (who may open it, reasons, the week by its own limits, each figure's rows adding up, no guest in any answer). For the register: `tests/unit/rules/risk-register.test.ts`; `scripts/risk-check.mjs` on the running server (who may change it, the seeds once, reasons, the event log, tasks and R38 on the right day).
