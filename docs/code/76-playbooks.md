# 76 Playbooks: what the app does when a rule is crossed

Decisions D449 and D450 (#1089, epic #1085). The limits are the rulebook's ([71](71-rulebook.md)); the numbers are the measures' (D431). Everything here is in `layers/rules/server/playbooks/`.

| File | What it is |
| --- | --- |
| `registry.ts` | The playbooks, as data; their switches (`PLAYBOOK_RULES`); `runLevel()` |
| `judge.ts` | Pure: a day's parts of a measure against a rule's limits → crossed, clear or unknown |
| `actions.ts` | The fixed list of what may be done, each with its server check, its undo and its door; `perform()` |
| `gate.ts` | `mustBeApproved()`: nothing behind a one-way door without an approval |
| `run.ts` | The hourly look, doing, declining and undoing, telling the owner, the banners |

## How a run goes

`rules.playbooks` runs at 52 minutes past each hour, after the measures (:07, and 06:37 for the night's). For each playbook that is on:

1. `judge()` holds the measure's latest day against the rule's limits. Each partner or company is a subject of its own; two limits crossed by one subject are one breach with two reasons.
2. **Crossed, with no open run:** `ready()` says what acting would do, and a `rule_run` row is written with the measure's values, traced as `rules.playbook_task`. Level 1 is `open`, 2 is `acting` and done at once, 3 is `waiting`. Nothing to do (no stop of the partner's is booked at once) is `nothing`, nobody is told, and it is looked at again each hour. What another task did already isn't nothing: this one asks to hold it too.
   **Crossed, with an open run:** the same breach, and nothing starts, unless `newlyCrossed()` finds another line of the rule over (`goOn()`).
3. **Clear, with an open run:** the breach ends. A task nobody answered is `passed`, a banner comes down, and what was done stays until somebody undoes it.
4. **Unknown:** nothing. A measure whose job stopped is unknown too (`NIGHTS_BEHIND`).

`rule_run_once_a_breach` (unique while `ended_at` is empty) is what makes it once a breach, however many looks and servers there are. The row is the state: nothing searches the event log.

**A stop half way:** a run still `acting` after 5 minutes is taken up again. So `act()` must find what it did the first time and say so, and keep what an undo needs *before* it changes anything (`before`).

## Add a playbook

A row in `PLAYBOOKS`. `playbookProblems()` (run by `playbooks.test.ts`) names what doesn't fit: a rule or limit that isn't there, a measure that isn't the rule's. Its switch appears by itself, off.

- `part: 'partner:*'` is a run for each partner. `about` names the subject when the part doesn't (`used:<id>` is a company).
- `times` takes the limit to the measure's unit (5% is 500 basis points).
- `fromLimit`, `from` and `until` say on which days it counts.

## Add an action

A key in `ACTION_KEYS` and a row in `ACTIONS`:

- **`door`** is the one-way door it is behind, or null. Money, a message to someone new, a delete and publishing each have one, and then it is only ever level 3. `one-way-doors.test.ts` lists all that `actions.ts` may use (`MAY_USE`): a new function is a line there, read by Josh.
- **`ready()`** looks and says; it changes nothing. A person does what these words say, so they name what changes and what doesn't.
- **`act()`** goes through the other layers' own functions, never their tables. `by` is null when the app does it by itself.
- **`undo()`** puts back what stood before, and leaves what somebody changed since.

Call `perform()` and `putBack()`, never `act()` or `undo()`.

## A partner's instant booking, paused

`layers/catalogue/server/utils/instantPause.ts` (D450). In a query, select `bookingModeNow`, never `product.bookingMode`; for an occasion's own way of booking, `modeNow(item.booking, p.instantPaused)`. An occasion's wins over the product's, which is why the pause is on the agreement and not on the products.

## Routes

All sys-admins; doing and undoing with two-step sign-in.

| Route | What |
| --- | --- |
| `GET /api/admin/playbooks` | The playbooks with switch and level; tasks waiting, done and earlier |
| `GET /api/admin/playbooks/flags` | The banners up now (`RuleFlags.vue`, on every System page) |
| `POST /api/admin/playbooks/look` | Look now: 202 with the job |
| `POST /api/admin/playbooks/runs/:id/accept`, `/decline`, `/undo` | Do it, say no with a reason, put it back |
| `GET`, `PUT /api/admin/rules/playbooks` | The switches |

## Checks

`tests/unit/rules/playbooks.test.ts`, `tests/unit/catalogue/instant-pause.test.ts`, "what the app may do by itself" in `one-way-doors.test.ts`; `scripts/playbooks-check.mjs` on the running server (each level, one run a breach, the pause everywhere a guest looks, undo, a stop half way, two rules on one partner, credit off and back, a banner up and down).
