# 76 Playbooks and approvals: what the app does when a rule is crossed, and what waits for a yes

Decisions D449 and D450 (#1089) and D451 (#1090), epic #1085. The limits are the rulebook's ([71](71-rulebook.md)); the numbers are the measures' (D431). Everything here is in `layers/rules/server/playbooks/`.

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
2. **Crossed, with no open run:** `ready()` says what acting would do, and a `rule_run` row is written with the measure's values, traced as `rules.playbook_task`. Level 1 is `open`, 2 is `acting` and done at once, 3 is `waiting`, with an approval in the inbox. Nothing to do (no stop of the partner's is booked at once) is `nothing`, nobody is told, and it is looked at again each hour. What another task did already isn't nothing: this one asks to hold it too.
   **Crossed, with an open run:** the same breach, and nothing starts, unless `newlyCrossed()` finds another line of the rule over (`goOn()`).
3. **Clear, with an open run:** the breach ends. A task nobody answered is `passed`, a banner comes down, and what was done stays until somebody undoes it.
4. **Unknown:** nothing. A measure whose job stopped is unknown too (`NIGHTS_BEHIND`).

`rule_run_once_a_breach` (unique while `ended_at` is empty) is what makes it once a breach, however many looks and servers there are. The row is the state: nothing searches the event log.

**A stop half way:** a run still `acting` after 5 minutes is taken up again. So `act()` must find what it did the first time and say so, and keep what an undo needs *before* it changes anything (`before`).

## Add a playbook

A row in `PLAYBOOKS`. `playbookProblems()` (run by `playbooks.test.ts`) names what doesn't fit: a rule or limit that isn't there, a measure that isn't the rule's. Its switch appears by itself, off.

- `part: 'partner:*'` is a run for each partner, `'stop:*'` for each stop of a booking. `about` names the subject when the part doesn't (`used:<id>` is a company).
- `at` names a limit that is a time of day: the line counts only from then. Each look asks for another at that very minute (`lookAtTheirTimes()`), and works the measure out as it looks (D474).
- A measure that says who is due something, and not how the rule is doing, is the rule's `forPlaybooks`: the control room goes on showing the rule's own (R11's `come_backs_due`).
- `live: true` works the measure out as it looks, for one that changes by the minute (R28). `askForALook()` asks for a look at that minute.
- `reached: true` crosses at the limit, not past it (R8's seventh day).
- `times` takes the limit to the measure's unit (5% is 500 basis points).
- `fromLimit`, `from` and `until` say on which days it counts.

## An action whose first time waits

`firstWaits` (#1099, D510) answers whether an action's first is still to come. While it is, the runner starts it at level 3 and `perform()` refuses it without a yes, whatever the rule's level; a task pressed meanwhile goes to the inbox. After it, the rule's own level counts. `overOnceAnswered` ends a run as soon as it is done or declined, for an action about whoever is due and not about a number that has to come back: somebody due the next hour is a run of their own. `send_come_back` (R11, [93](93-come-back-messages.md)) has both.

## Add an action

A key in `ACTION_KEYS` and a row in `ACTIONS`:

- **`door`** is the one-way door it is behind, or null. Money, a message to someone new, a delete and publishing each have one, and then it is only ever level 3. `one-way-doors.test.ts` lists all that `actions.ts` may use (`MAY_USE`): a new function is a line there, read by Josh.
- **`ready()`** looks and says; it changes nothing. A person does what these words say, so they name what changes and what doesn't. `byHand` in its answer says that only a person can do it now: the run is a level 1 task, whatever the rule's level (#1097).
- **`act()`** goes through the other layers' own functions, never their tables. `by` is null when the app does it by itself.
- **`undo()`** puts back what stood before, and leaves what somebody changed since.

Call `perform()` and `putBack()`, never `act()` or `undo()`.

## Trip days' four

`chase_partner`, `chase_driver`, `call_duty_partner` and `call_duty_driver` (R26, R27, D474) are `layers/tripdays/`'s own functions: [82](82-trip-days.md). `tell_host_car` (R27, D533) emails a ride's host that its owner still hasn't chosen a car ([98](98-ride-prices.md#which-car-is-coming)). `call_duty_incident` (R28, D476) is the same call about an incident nobody has taken. An undo stops what is still to be sent; it can't take back a message.

## A campaign's ad set

`pause_ad_set` (R8, D502) is [90](90-channel-cost.md)'s: at Meta, only the ad set named for that campaign, only off, and on again by its undo.

## A partner's instant booking, paused

`layers/catalogue/server/utils/instantPause.ts` (D450). In a query, select `bookingModeNow`, never `product.bookingMode`; for an occasion's own way of booking, `modeNow(item.booking, p.instantPaused)`. An occasion's wins over the product's, which is why the pause is on the agreement and not on the products.

## The approvals inbox

`layers/rules/server/approvals/`: `kinds.ts` (what can be approved), `seal.ts` (pure: the seal, who may), `settings.ts` (how long), `approvals.ts` (asking, a yes, a change, a no, running out). Its job, `rules.approvals`, runs every ten minutes and whenever something is asked.

**Ask for something** from the server with `askApproval({ kind, input, why, source: 'desk', desk })`. You name the kind and what it is about; the inbox works out the words. A person asks through `POST /api/admin/approvals`, for the kinds in `ASKED_BY_PEOPLE`.

**Add a kind:** a key in `KIND_KEYS` and a row in `KINDS`.

- `door` as for an action. `money` keeps whoever asked from approving it.
- `look()` changes nothing, and returns the words and `now`: everything a yes stands on that could change. Leave something out of `now` and a yes can be given to a state nobody read.
- `hold()`, for money: runs in the yes's own transaction, takes the locks and reserves. Throw `ChangedSince` when anything isn't as it was sealed.
- `act()` is called once, by the approval that claimed it. Say `unsure` when it may have been done.
- `outcome()` reads what came of one whose answer was lost, from its own record. It does nothing.
- `edit()` checks what an approver may change. It never makes money more.
- `fields` are the boxes the inbox shows: `unit: 'pesewas'` is one amount, `unit: 'words'` a list of messages with a box each, at most `max` letters (#1271, D491). `edit()` is given the same shape back.
- `beside()` answers for all of a kind's approvals at once, each time the inbox is read: `link` to what it is about, `copies`, for each message that can be copied when it was sent or null, and `note`, what became of it since. It isn't sealed or kept, so nothing a yes depends on goes there.
- `mail` is what the team's email says in place of `will`, for a kind whose words can hold what a guest wrote (#1361).
- `declined()` runs after a no, for a kind with a clock of its own (#1098). What it throws never fails the no.
- `copy()` gives an approved one's words as they go out, or `cant` with why. Names are put in here and nowhere before.

`sales_draft` (#1096, D472) is a kind whose input is words: `look()` puts all of them in `will`, `edit()` takes new ones, and its `act()` marks a draft ready to copy. They are changed and copied in the inbox or on the lead's page, through the same routes.

`review_reply` (#1098, D492) is a reply to a guest, one message, drafted by the app itself (`desk: 'app'`). It uses three things any kind may: `doorSays` (its door in its own words), and from `beside()` `said`, somebody else's words read as the inbox is shown and never kept with it, and `due`, when a rule says it should be done by. [87](87-review-replies.md).

`content` (#1101, D513) is the content queue's, behind the publishing door: words and a picture a person publishes. Its input holds a fingerprint of the words, never the words, so a guest's no leaves none here (D512). A kind with `there` can't be approved from the inbox, which says where instead: on its own page, beside the picture.

A playbook's action needs no kind of its own: `perform()` asks for the approval it is done under, claimed for that run (`claimedFor()`).

**What waits with no run is closed when nothing is left to do.** A playbook takes its own back when its number comes back inside its limit (`withdrawFor`). A refund request or a desk's draft has nobody to do that, so the job calls its `look()` again every turn and closes it as **Nothing left to do** when it answers `nothing`, without an email (#1276). `nothing` means it can't come back: money only spoken for (a refund still on its way, a payment held for one) answers `cant`, and the request waits. A new kind with no run follows the same rule.

**The run and its approval move together.** Declined, run out or withdrawn closes both in one transaction. One cut off by a stop is finished by the playbooks' look when it had begun, and asked for again when it hadn't. One with nothing to do by the time it is asked for ends as **Nothing to do**, so it can't hold a later breach back. Another line of its rule crossed while it waits is added to the approval, and the team is told.

## Routes

All sys-admins; doing and undoing with two-step sign-in.

| Route | What |
| --- | --- |
| `GET /api/admin/playbooks` | The playbooks with switch and level; tasks waiting, done and earlier |
| `GET /api/admin/playbooks/flags` | The banners up now (`RuleFlags.vue`, on every System page) |
| `POST /api/admin/playbooks/look` | Look now: 202 with the job |
| `POST /api/admin/playbooks/runs/:id/accept`, `/decline`, `/undo` | Do it, say no with a reason, put it back |
| `GET`, `PUT /api/admin/rules/playbooks` | The switches |
| `GET /api/admin/approvals` | What waits, soonest to run out first, and the last answers |
| `POST /api/admin/approvals` | Ask for a refund (201) |
| `POST /api/admin/approvals/:id/approve`, `/edit`, `/decline` | Yes to a seal, a change, a no with why |
| `GET /api/admin/approvals/:id/words` | An approved draft's words to copy, names in; 409 with why when they can't be |
| `GET`, `PUT /api/admin/rules/approvals` | How long they wait |

## Checks

`tests/unit/rules/playbooks.test.ts`, `tests/unit/catalogue/instant-pause.test.ts`, "what the app may do by itself" in `one-way-doors.test.ts`; `scripts/playbooks-check.mjs` on the running server (each level, one run a breach, the pause everywhere a guest looks, undo, a stop half way, two rules on one partner, credit off and back, a banner up and down).

Approvals: `tests/unit/rules/approvals.test.ts`; "a yes does what was shown" in `one-way-doors.test.ts`; `scripts/approvals-check.mjs` with a stand-in Paystack (a stale page, something changed since, two yeses at once, two requests on one payment at once, running out, one's own money, a change, a lost answer, a stop half way).
