# 43 Groups: shared trip plans (#99, D160, D161)

One plan, many people (D31). The planner's **Plan it together** puts the plan on the server behind `/g/<code>`; the group reads it, votes, comments and suggests; organisers settle, change and book it. Design: the "Groups (#99)" row of the v2 guest concepts canvas (B, with C's this-or-that cards).

## Files

| File | What it does |
| --- | --- |
| `server/database/schema/group.ts` | `group_plan` (code, plan, version, plan_rev), `group_member`, `group_question`, `group_vote`, `group_comment`, `group_suggestion`, `group_join_code`, and who's coming, `group_traveller` (#100, D176; migration `0051_group_roster.sql`). No `organization_id`: a plan isn't any tenant's until it's booked. RLS on, no policy (migration `0047_groups.sql`) |
| `layers/groups/shared/utils/groupPlan.ts` | The rules both sides use: the code alphabet, first names, `buildOptions()` (what an organiser may ask), `settlePlan()` (what settling does to the plan), `tally()`, `questionOpen()`, faces. Unit tests: `tests/unit/groups/group-plan.test.ts` |
| `layers/groups/shared/utils/groupRoster.ts` | Who's coming (D176): `sizeAfter()` (joining fills an unnamed place, dropping out takes one away), `applyRoster()` (each stop's count from the choices; stays split over rooms keep adding up), `partsByChoices()` (each person's part, to the pesewa), `cleanNote()` (no links or phone numbers), `unnamedOn()`, `plannerView()`. Unit tests: `tests/unit/groups/group-roster.test.ts` |
| `layers/groups/server/utils/groupData.ts` | The switch (`joinCodeOn()`), codes and tokens, `checkPlan()` (through the quote engine), the SMS code (`sendJoinCode()`, `useJoinCode()`), `checkJoiner()`, `groupView()` (what the page shows), `forgetOldGroups()`, `leaveGroup()`; the list: `changeRoster()` (under a lock on the plan), `withRoster()` (the list's counts on a plan an organiser changes), `mayEdit()` |
| `layers/groups/server/api/groups/codes.post.ts` | `POST /api/groups/codes`: text a code |
| `layers/groups/server/api/groups/index.post.ts` | `POST /api/groups`: share a plan; the sharer is its first organiser |
| `layers/groups/server/api/groups/[code]/index.get.ts` | `GET /api/groups/:code`: the plan as the group sees it; `?since=<version>` answers `{ same: true }` when nothing changed |
| `layers/groups/server/api/groups/[code]/join.post.ts` | `POST /api/groups/:code/join`: join as a member |
| `layers/groups/server/api/groups/[code]/act.post.ts` | `POST /api/groups/:code/act`: everything people do, one body per action (`do`): vote, comment, uncomment, suggest, leave, the list (coming, add, choose, note, drop) and their own flights (`flight`, #644, D298: `group_member.flights`, docs/code/47); and for organisers ask, settle, withdraw, decide, organiser, plan, wishes |
| `layers/groups/server/api/groups/[code]/split.post.ts` | `POST /api/groups/:code/split` (#101, D177, D178): organisers preview and start a split, cover a share, take someone out, `remind` a payer or `all` and show or hide the `amounts` (#102); a payer takes themselves out. A money door, and a messages door for `remind` |
| `layers/groups/server/api/groups/[code]/pay.post.ts` | `POST /api/groups/:code/pay`: a member pays their own share (the server's amount, their own reference), or with `change` their part of a weather change (#642, D288). A money door |
| `layers/groups/server/plugins/groupForget.ts` | Nightly 03:41 Accra: forget members System → Guests and data's days after the trip (60 by default, those in force when the plan was shared, D282) |
| `layers/groups/server/utils/groupAsks.ts` | Ask to join (#1130, D428): asking, letting in, not this time, taking out's block, the messages and what is kept |
| `layers/groups/server/api/groups/[code]/ask.post.ts`, `ask.delete.ts` | `POST`, `DELETE /api/groups/:code/ask`: ask to join, take it back |
| `layers/groups/server/api/groups/index.get.ts` | `GET /api/groups`: which way a new plan starts, for the start sheet |
| `layers/groups/app/pages/g/[code].vue` | The group page; someone who has to ask gets `GroupAsk`, organisers `GroupDoor` and its `GroupDoorSheet` |
| `layers/groups/app/components/GroupMoney.vue` | The group's booking for members: status, who has paid (amounts for organisers and each payer's own, unless shown, #102), Pay my share, and for organisers pay it all or split it, cover, take out, remind, show amounts (#101, #102) |
| `layers/groups/shared/utils/groupMoney.ts` | The payment tracker (#102, D217): `payState()`, `trackPayers()` (amounts hidden from members unless shown), `paidCount()`. Unit tests: `tests/unit/groups/group-money.test.ts` |
| `layers/groups/app/components/Group*.vue` | Sheets, each loaded only when opened: join or start (`GroupJoinSheet`), one stop (`GroupStopSheet`: vote, settle, comments, ask), this or that (`GroupDeck`), who's in and suggest (`GroupPeopleSheet`), who's coming with choices and parts (`GroupRosterSheet`) |
| `layers/groups/app/composables/useGroup.ts` | The member's token on the phone and the calls with it |
| `layers/catalogue/app/pages/plan/[theme]/index.vue` | **Plan it together** under the day; `?g=<code>` opens the group's plan for an organiser to change or book |
| `layers/groups/shared/utils/surprise.ts` | Surprise mode (#134, D180): checking the organisers' settings and clues, when a stop opens, and `surpriseView()`, what the guest of honour's link shows at a given moment. Unit tests: `tests/unit/groups/surprise.test.ts` |
| `layers/groups/server/api/surprise/[code].get.ts` | `GET /api/surprise/:code`: the guest of honour's link, worked out on each request |
| `layers/groups/app/pages/s/[code].vue` | The guest of honour's page: teaser and countdown, then the day opening stop by stop |
| `layers/groups/app/components/GroupSurpriseSheet.vue` | Make it a surprise: name, teaser, what shows, how it opens, their number; send their link |
| `scripts/group-check.mjs` | The flow against a running server (smoke test) |

## Who may do what

| | Anyone with the link | Member (token) | Organiser |
| --- | --- | --- | --- |
| Read the plan, first names, votes, comments | yes; on Ask to join (D428) the day and price alone | yes | yes |
| Vote, comment, suggest, leave, take back own comment | — | yes | yes |
| Put themselves on the list, add someone by first name | — | yes | yes |
| Change a person's choices or note, take them off the list | — | themselves and people they added | anyone |
| Read a note on the list | — | their own and people they added | yes |
| Say who can join, let someone in or not, take a member out (D428) | — | — | yes |
| Ask, settle, take a question back, add or decline a suggestion, take back any comment, make an organiser, replace the plan, change its wishes for the host | — | — | yes |
| Read the wishes for the host (#868) | — | yes | yes |

The token is 32 random bytes, kept in `localStorage` under `senchi:group:<code>` and sent as `x-group-member`; the server keeps only its sha256. No token: 401. A member asking for an organiser's move: 403. Joining again with the same number makes the same member with a new token (the old one stops working).

## A tour organiser's trip (#892, D416)

Once `opened_at` is set, the first column above no longer holds: `groupView()` gives anyone without a member's token the day alone, with no names, votes, comments or meeting points. Joining takes places (`changeRosterIn()`, inside the join's own transaction), the last organiser hands over before leaving, and a member can let the organiser have their number (`act`: `share`). See [70](70-organisers.md).

## The words under its link (#1198)

WhatsApp and search show the page's description: "The plan for <day> in <town>. Vote on the choices and comment." `groupView().town` comes from `planTown()` (`layers/groups/server/utils/planTown.ts`): the towns of the stops' own places, each within System → Planner's `outKm` (5 km by default) of a town in `ghanaTowns.ts`, or Accra within its `accraKm`, in the day's order and never a ride's. A stop on the map but far from any town is named by none. An occasion's own stop counts while it is still a draft (D41); of two businesses' products with one slug, the oldest published. Two are both named, more end in "and more". With no stop on the map it is the town the hosts' other listings are in, when every one of them is in one town; otherwise no town is said. A trip open to join names it too (a town isn't where to meet, D416); a locked surprise never does (D180). Tests: `tests/unit/groups/plan-town.test.ts`, `scripts/group-check.mjs`.

## Who can join (#1130, #1065, D428)

`group_plan.join_by` is `link` or `ask`; `asksFirst()` (`layers/groups/server/utils/groupAsks.ts`) is the one test, and a tour organiser's trip never asks. Everything about asking is in that file.

- **Outside, on `ask`:** `groupView()` answers anyone without a member's token with `lockedView()` plus D416's `strangerTrip()` and `ask` (`AskView`: who to ask, the price, `open`, `full` or `closed`, and what this phone asked). On a surprise `ask` comes with nothing of the plan. A field added to the stranger's view is read by people outside every such plan.
- **A request** is a row of `group_ask`: first name, line (`cleanNote()`), the number, its `phoneKey()` and the hash of the key kept on the phone that asked. `POST …/ask` makes it, `DELETE …/ask` takes it back. **Let in** (`letIn()`) moves name, number and key into `group_member` and takes the row with one `DELETE … RETURNING`, so a request answered or taken back at the same moment lets nobody in; that phone's next look is a member's. It refuses a surprise's guest of honour who asked before it was theirs, and giving their number drops their request.
- **States:** `waiting`; `declined` and `taken_out`, which `keptOut()` refuses in `ask` and `join`, after the code, so only the number's owner is told; a number no code was sent to (outside Ghana, or codes off) gets one answer, `NOT_FROM_HERE`, whether it is in the plan, waiting or was told no; `opened`, waiting when the plan went back to `link`, kept until they are told or join.
- **Organisers' moves** in `act`: `door` (`by`), `letin`, `notnow`, `allow` (lifts a no), `takeout` (`leaveGroup(…, true)`, which writes the block in the same transaction). `door` in the view lists who waits and who may not join.
- **Someone taken out** leaves as if by themselves; `dropOnLeave()` first, and a share still `due` or with money in it refuses the move.
- **Messages:** `tellOrganisersSoon()` queues `groups.asks` after `asksGapMinutes`, one waiting job a plan (pg-boss's `short` policy), and `tellOrganisers()` puts it off until `asksApartMinutes` after the last such message in `message_log`; it marks what is told and queues `groups.tell` for each organiser. Answers go by `groups.tell` at once. `sendGroupNews()` looks again as it sends. The words are `planNews()`, with no name in them.
- **Kept:** the nightly job clears a no's name (to `NAME_GONE`, empty) after `asksKeptDays` and a number a day after its answer (`forgetOldAsks()`), and all of it with the plan.

## Versions

- `version` goes up on every change (a vote, a comment, a join). Open pages ask `GET …?since=<version>` every 15 seconds while on screen and fetch the plan only when it moved.
- `plan_rev` goes up only when the plan itself changes (settling, adding a suggestion, saving from the planner). The planner sends back the `plan_rev` it opened with; a different one is 409, so an organiser never overwrites another's change. Votes and comments don't block saving.

## Who's coming (#100, D176)

`group_traveller`: a first name, the stops the person skips (`skips`, product slugs) and a note (200 characters, no links), linked to the member when they put themselves on (`member_id`, once per member: `group_traveller_one_per_member`) and to whoever added them (`added_by`). Every change runs in `changeRoster()`: the plan's row is locked, the change is made, the size follows `sizeAfter()` and each stop's count `applyRoster()`; a stop left with nobody is 409 and nothing changes. Stays (`price_basis = 'night'`) can't be skipped and split rooms keep adding up to the group, also with nobody named. A stop's count is the named people on it plus the unnamed places on it (`unnamedOn()`): all of them, unless the planner kept the stop for part of the group, whose own count is kept as `planned` on the stop; then names fill its places first and unnamed places only make it up to that count. The page gives the planner `plannerPlan` (the planner's counts, `plannerView()`); the server works out the list's again on save, and `keepPlanned()` carries `planned` through settling and adding a suggestion, which also keep the group's size as it stands. Taking off the last person on a stop keeps their place unnamed (`keepPlaceIfStuck`), as leaving does. The plan's `plan_rev` doesn't move (the counts aren't an organiser's change); an organiser's `plan`, `settle` and `decide` lock the row and take the list's counts (`withRoster()`), and the planner can't save a size below the list (409). Skips of stops that left the plan are dropped. `groupView()` adds `roster` (names, faces, choices, each person's `partPesewas` from `partsByChoices()` over the same quote lines the page shows, a note only for those who may change the person, `canEdit`), `unnamed` (places and what they come to), `skippable` and `myPlace`. A member leaving comes off the list in `leaveGroup()`; if that would leave a stop with nobody, the group keeps their place unnamed.

## The group's booking (#101, D177, D178)

An organiser books from the planner opened with `?g=`; the Book sheet sends `group` and the token, and the server books the plan it keeps (`docs/code/34-bookings.md`, Split payment). `groupView()` adds `booking` for members (null for readers): `splitView()` (status, method, deadline, total, paid, each payer's first name, share, paid and left, `me`), a `stamp` that changes when the money does, and for organisers `link` (the booking page with its signed token). `GET ?since=&m=<stamp>` answers `{ same }` only when both match, so payments show within 15 seconds; `?check=1` (back from Paystack, `?paid=1` on the page for two minutes) asks the server to verify the member's open share. Leaving the plan before paying drops a payer out of the split (`dropOnLeave()`).

**The tracker (#102, D217).** `bookingFor()` passes `splitView()`'s payers through `trackPayers()`: every member gets each payer's `state` (paid, deposit_paid, part, owes, covered, dropped) and `paidCount`; amounts (`sharePesewas`, `paidPesewas`, `leftPesewas`, `nowPesewas`, the booking's `paidPesewas`) are null for a member who isn't an organiser, except their own, unless `group_plan.show_amounts` is on (`do: 'amounts'`). Organisers get `remindedAt` and `unreachable` per payer (`lastReminded()`, which asks `reminderReach()` in `layers/booking/shared/utils/reminderReach.ts`: a reminder that went, was held or is being sent is "Reminded"; no route, no address, or a refusal first tried six hours ago or more is a dead end, and a payer with nothing else is `unreachable`, #1004, D421; tests `tests/unit/booking/reminder-reach.test.ts`). `moneyStamp()` is a hash. **Reminders (D218)** are in `docs/code/34-bookings.md` (Split payment).

**The organiser's reward (#1100, D493).** `reward` in the view, for members: whether the organiser's place is free once enough have paid, and how far the group is ([70](70-organisers.md)). Once it is given, `total` is the booking's and the organiser's share reads Free.

**Quotes (#534, D221).** A request shows "The host is pricing the day"; once `quoted`, organisers pay it all or split it until the quote's last day (`GroupMoney`: `quote`, `waiting` covers `quoted`).

**Team budgets (#103, D219, D220).** `group_plan.budget` (`GroupBudget`: company, `perPersonPesewas` or `totalPesewas`), set by organisers with `POST /api/groups/:code/split` `do: 'budget'` (checked by `checkBudget()` in `groupMoney.ts`, inside System → Bookings' allowance and budget bounds, D273; `clear: true` takes it off; audited `group.budget_set` / `group.budget_cleared` with the amounts). `groupView()` adds `budget` (with `allowancePesewas`) for members and each roster person's `overPesewas`. `GroupRosterSheet` shows and edits it; `GroupMoney` offers the split `allowance` when the plan has one.

**Once booked (#753, D340).** `planStops(plan, groupId)` draws the stops from the booking's lines (`bookedDay()`, the trip card's statuses), as `/api/trips/:token` does; until then from the plan. The group page, the guest of honour's page and the album all call it. `bookedDay()` also says which stops the weather swapped, so their comments follow, and which it repriced, so those show their lines' prices and the plan's own total is left out. `groupDayLines()` folds the lines for a page anyone with the link reads: one car from the airport with no landing time (D298), one row for a stay. The view's `date`, `nights` and `booked` are the booking's. `ask`, `settle`, adding a suggestion, `plan` and `wishes` are 409. `groupLooksAgain()` (in `weatherPlans.ts`) bumps the plan's version when a move, a change or staff's new date applies, so open pages refresh.

## Wishes for the host (#868, D377)

`group_plan.wishes` (`GroupWish[]`: `at` a gap's time or empty, `text`, `by` the organiser's member id; migration `0119_group_wishes.sql`). `cleanWishes()` in `groupPlan.ts` tidies them. `POST /api/groups` takes a list. After that a page sends only what it changed, `{ add, remove }` (`wishChange()`), and `changeWishes()` makes it to the stored list under the plan's lock, each wish staying its writer's: with the plan (`do: 'plan'`), or alone (`do: 'wishes'`, which doesn't move `plan_rev`; the planner does it as the organiser books). `groupView()` gives members `wishes` without `by`; a reader and a locked surprise get none. `submitBooking()` reads them from the locked plan (`wishLine()`), never from the request, so the host reads them as the guest's note (D354); while that booking stands, held or paid (`linkedBooking()`), changing them is 409. `wishesWithout()` takes a member's out when they leave or are forgotten; `forgetOldGroups()` clears them all.

## Questions

One undecided question a stop (a partial unique index, `group_question_one_per_stop`): settle it or take it back to ask again. A vote past its closing time is shown closed by the page as well as refused by the server. Comments carry the stop they belong to (`stop` in the view), so a question's discussion stays with its stop after it is settled or taken back, and a swap moves the stop's comments to what took its place. Kinds: `time` (2 to 4 times; the stop's departures from its schedule when it has two or more, else typed), `swap` (the stop and 1 to 3 other things on sale of the same kind), `keep` (keep or skip). Settling runs `settlePlan()` and then `checkPlan()` (the quote engine), so a settled plan is always one the planner could price. A swap or skip withdraws other open questions on the old stop; replacing the plan withdraws open questions on stops it dropped. `closesAt` (optional) stops votes; organisers can still settle.

## The SMS code (D161)

`NUXT_GROUP_JOIN_CODE` (default on). `POST /api/groups/codes` takes the group's code (join) or the occasion's slug (start), and the text names the occasion from the database, never words from the request. A Ghana mobile (also written `00233…`) gets a 6-digit code through `sendSms()` and the outbox: on staging, only allowlisted numbers receive it (others get `why: 'held'` and can't join while the switch is on). A number outside Ghana joins without one, but while the code is on it can't take over a member it already is (409). Each try is counted, in one statement, before the code is compared. Stored: HMAC of the phone, HMAC of phone and code, expiry (10 minutes), tries (5). Codes older than a day are deleted nightly.

## Surprise mode (#134, D180)

`group_plan.surprise` (jsonb: `forName`, `tease`, `wear`, `showDate`, `showPickup`, `reveal` each or all, `revealTime`, `opened`, `clues`), `surprise_code` (the guest of honour's link, unique, set exactly when `surprise` is: a check constraint) and `surprise_phone_key` (HMAC of their number, or null). Organisers change them through `act`: `surprise` (`on: false` clears all three), `clue` and `open` (a stop, or `all`), each under the plan's row lock.

- **Locked view:** `groupView()` answers `lockedView()` to anyone without a member's token while `surprise` is set: no name, date, stops, prices, people, questions or comments, the occasion "A plan shared with you" and no theme. The page shows **Join to see the plan**; after joining it fetches the full view with the token.
- **Their number:** `isGuestOfHonour()`. `POST /api/groups/codes` answers `{ sent: true }` and makes no code (after its rate limits, so numbers can't be probed faster than codes); `join` answers 403 with the wrong-code words (`WRONG_CODE`), before the code and again under the plan's row lock. Setting a number that is already a member's is 409. On a surprise plan an unchecked number never takes over a member, even with the code switch off. The code's text says "to plan a trip together" on a surprise plan.
- **What opens when:** `surpriseView(surprise, { date, stops, pickup }, now, surprise.openBefore)`. Nothing before the first day (Ghana time = UTC). Then each stop is open when it's `openBefore` minutes (kept on the surprise when made, 30 by default and for one made before; System → Groups and split payment, #662, D276) before its start (`each`), at `revealTime` on the first day (`all`), when it's in `opened`, or once the trip's last day is over. A sealed stop carries only `opensAt` and its clue. The stops come from `planStops()`, the same layout the group page uses.
- **Booking:** the Book sheet sends `group` (the plan's code) when the planner was opened from a group; `submitBooking()` keeps the plan's id in `booking.group_plan_id`. Whether a booking is a surprise is read from the plan each time: `isSurprisePlan()` for `bookingView()` (the booker's page and staff's), an `exists` in `partnerStops()` and `notifyPartnerAsks()`. `askNotice()` puts `SURPRISE_PARTNER_NOTE` first in the email, the subject and the SMS. `GET /api/trips/:token` answers 404 for a surprise; the booking page hides **Plan it with your group** and leaves the link out of the calendar file.

## The group's hunt (#934, D386)

A plan can have a treasure hunt between its members' teams. `groupView()` carries only what the way in needs (`huntOnPlan()`); the hunt itself is at `/hunt/<code>`, read with the same `x-group-member` token. Joining a plan moves the hunt's version (`huntJoined()`), and leaving or forgetting takes the member out of it first (`dropHuntPlayers()`, `forgetHunts()`), before `group_member` is touched. [67 Go hunts](67-go-hunts.md).

## Data and logs

First name, phone (E.164), votes and comment text; on the list, first names, choices and notes (no phone). Phones are never returned by any route and never logged; logs say `[groups] new group <tag>: N stops` (a short hash, not the code) and the nightly counts. A surprise plan takes no new member from the trip's first day (D258); members already in may join again on another phone. Leaving forgets the member at once, empties their own comments (D260), takes out the wishes they wrote (#868) and takes back their votes on undecided questions (votes count only people still in the plan); the last organiser to leave hands over to the member who joined first, and a plan with no organiser makes the next joiner one; 60 days (by default) after the trip's last day everyone in the plan is "Guest", numbers and tokens are gone, comments are emptied, the wishes cleared and the list keeps no name, note or choice; someone taken off the list is forgotten the same way at once. The stops stay (no personal data). System → Guests and data finds a member by phone, puts their part in the guest's copy and, after the trip, forgets it on request the same way (#515, D231; `layers/booking/server/utils/guestData.ts`). It also finds a surprise's guest of honour by their number's keyed hash (`phoneKey()`, D266): their copy holds the name and words the organisers gave, and forgetting after the trip clears the surprise as turning it off does.

## Checks

- `tests/unit/groups/group-plan.test.ts`: the rules; `tests/unit/groups/group-roster.test.ts`: the list's sizes, counts and parts.
- `scripts/group-check.mjs` (smoke): codes (no occasion, the words, 00233, wrong, missing, used, held, outside Ghana, a takeover refused), reading without a token and with one, no phone in any answer or the server log, 401 and 403, asking, voting, comments, suggestions, settling, `plan_rev` conflicts, organisers, leaving (votes stop counting, hand-over to the next joiner), who's coming (coming, adding, choices, notes for members only, who may change whom, the size and counts following, parts adding up to the total, the planner refused below the list, a stop left with nobody refused, leaving taking a member off), and the nightly job forgetting a plan, and its list, 60 days (by default) after the trip.
- `tests/unit/groups/surprise.test.ts`: what the guest of honour's link shows before the day, on the day and after; settings and clues.
- `tests/unit/booking/partner-portal.test.ts`: the surprise line in a partner's notice, and none on a plain booking.
- `scripts/group-check.mjs` (smoke): the locked view, the guest of honour's link before and on the day, their number refused, clues and opening early, turning it off.
- The page is in the axe and Lighthouse runs (`AXE_EXTRA`, `LHCI_EXTRA` from `.group-page`), and so are a surprise's locked group page and its guest of honour's link, on the day and a month ahead (the group check writes all four to `.group-page`).
