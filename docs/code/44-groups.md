# 43 Groups: shared trip plans (#99, D160, D161)

One plan, many people (D31). The planner's **Plan it together** puts the plan on the server behind `/g/<code>`; the group reads it, votes, comments and suggests; organisers settle, change and book it. Design: the "Groups (#99)" row of the v2 guest concepts canvas (B, with C's this-or-that cards).

## Files

| File | What it does |
| --- | --- |
| `server/database/schema/group.ts` | `group_plan` (code, plan, version, plan_rev), `group_member`, `group_question`, `group_vote`, `group_comment`, `group_suggestion`, `group_join_code`. No `organization_id`: a plan isn't any tenant's until it's booked. RLS on, no policy (migration `0047_groups.sql`) |
| `layers/groups/shared/utils/groupPlan.ts` | The rules both sides use: the code alphabet, first names, `buildOptions()` (what an organiser may ask), `settlePlan()` (what settling does to the plan), `tally()`, `questionOpen()`, faces. Unit tests: `tests/unit/groups/group-plan.test.ts` |
| `layers/groups/server/utils/groupData.ts` | The switch (`joinCodeOn()`), codes and tokens, `checkPlan()` (through the quote engine), the SMS code (`sendJoinCode()`, `useJoinCode()`), `checkJoiner()`, `groupView()` (what the page shows), `forgetOldGroups()`, `leaveGroup()` |
| `layers/groups/server/api/groups/codes.post.ts` | `POST /api/groups/codes`: text a code |
| `layers/groups/server/api/groups/index.post.ts` | `POST /api/groups`: share a plan; the sharer is its first organiser |
| `layers/groups/server/api/groups/[code]/index.get.ts` | `GET /api/groups/:code`: the plan as the group sees it; `?since=<version>` answers `{ same: true }` when nothing changed |
| `layers/groups/server/api/groups/[code]/join.post.ts` | `POST /api/groups/:code/join`: join as a member |
| `layers/groups/server/api/groups/[code]/act.post.ts` | `POST /api/groups/:code/act`: everything people do, one body per action (`do`): vote, comment, uncomment, suggest, leave; and for organisers ask, settle, withdraw, decide, organiser, plan |
| `layers/groups/server/plugins/groupForget.ts` | Nightly 03:41 Accra: forget members 60 days after the trip |
| `layers/groups/app/pages/g/[code].vue` | The group page |
| `layers/groups/app/components/Group*.vue` | Sheets, each loaded only when opened: join or start (`GroupJoinSheet`), one stop (`GroupStopSheet`: vote, settle, comments, ask), this or that (`GroupDeck`), who's in and suggest (`GroupPeopleSheet`) |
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
| Read the plan, first names, votes, comments | yes | yes | yes |
| Vote, comment, suggest, leave, take back own comment | — | yes | yes |
| Ask, settle, take a question back, add or decline a suggestion, take back any comment, make an organiser, replace the plan | — | — | yes |

The token is 32 random bytes, kept in `localStorage` under `senchi:group:<code>` and sent as `x-group-member`; the server keeps only its sha256. No token: 401. A member asking for an organiser's move: 403. Joining again with the same number makes the same member with a new token (the old one stops working).

## Versions

- `version` goes up on every change (a vote, a comment, a join). Open pages ask `GET …?since=<version>` every 15 seconds while on screen and fetch the plan only when it moved.
- `plan_rev` goes up only when the plan itself changes (settling, adding a suggestion, saving from the planner). The planner sends back the `plan_rev` it opened with; a different one is 409, so an organiser never overwrites another's change. Votes and comments don't block saving.

## Questions

One undecided question a stop (a partial unique index, `group_question_one_per_stop`): settle it or take it back to ask again. A vote past its closing time is shown closed by the page as well as refused by the server. Comments carry the stop they belong to (`stop` in the view), so a question's discussion stays with its stop after it is settled or taken back, and a swap moves the stop's comments to what took its place. Kinds: `time` (2 to 4 times; the stop's departures from its schedule when it has two or more, else typed), `swap` (the stop and 1 to 3 other things on sale of the same kind), `keep` (keep or skip). Settling runs `settlePlan()` and then `checkPlan()` (the quote engine), so a settled plan is always one the planner could price. A swap or skip withdraws other open questions on the old stop; replacing the plan withdraws open questions on stops it dropped. `closesAt` (optional) stops votes; organisers can still settle.

## The SMS code (D161)

`NUXT_GROUP_JOIN_CODE` (default on). `POST /api/groups/codes` takes the group's code (join) or the occasion's slug (start), and the text names the occasion from the database, never words from the request. A Ghana mobile (also written `00233…`) gets a 6-digit code through `sendSms()` and the outbox: on staging, only allowlisted numbers receive it (others get `why: 'held'` and can't join while the switch is on). A number outside Ghana joins without one, but while the code is on it can't take over a member it already is (409). Each try is counted, in one statement, before the code is compared. Stored: HMAC of the phone, HMAC of phone and code, expiry (10 minutes), tries (5). Codes older than a day are deleted nightly.

## Surprise mode (#134, D180)

`group_plan.surprise` (jsonb: `forName`, `tease`, `wear`, `showDate`, `showPickup`, `reveal` each or all, `revealTime`, `opened`, `clues`), `surprise_code` (the guest of honour's link, unique, set exactly when `surprise` is: a check constraint) and `surprise_phone_key` (HMAC of their number, or null). Organisers change them through `act`: `surprise` (`on: false` clears all three), `clue` and `open` (a stop, or `all`), each under the plan's row lock.

- **Locked view:** `groupView()` answers `lockedView()` to anyone without a member's token while `surprise` is set: no name, date, stops, prices, people, questions or comments, the occasion "A plan shared with you" and no theme. The page shows **Join to see the plan**; after joining it fetches the full view with the token.
- **Their number:** `isGuestOfHonour()`. `POST /api/groups/codes` answers `{ sent: true }` and makes no code (after its rate limits, so numbers can't be probed faster than codes); `join` answers 403 with the wrong-code words (`WRONG_CODE`), before the code and again under the plan's row lock. Setting a number that is already a member's is 409. On a surprise plan an unchecked number never takes over a member, even with the code switch off. The code's text says "to plan a trip together" on a surprise plan.
- **What opens when:** `surpriseView(surprise, { date, stops, pickup }, now)`. Nothing before the first day (Ghana time = UTC). Then each stop is open when it's 30 minutes before its start (`each`), at `revealTime` on the first day (`all`), when it's in `opened`, or once the trip's last day is over. A sealed stop carries only `opensAt` and its clue. The stops come from `planStops()`, the same layout the group page uses.
- **Booking:** the Book sheet sends `group` (the plan's code) when the planner was opened from a group; `submitBooking()` keeps the plan's id in `booking.group_plan_id`. Whether a booking is a surprise is read from the plan each time: `isSurprisePlan()` for `bookingView()` (the booker's page and staff's), an `exists` in `partnerStops()` and `notifyPartnerAsks()`. `askNotice()` puts `SURPRISE_PARTNER_NOTE` first in the email, the subject and the SMS. `GET /api/trips/:token` answers 404 for a surprise; the booking page hides **Plan it with your group** and leaves the link out of the calendar file.

## Data and logs

First name, phone (E.164), votes and comment text. Phones are never returned by any route and never logged; logs say `[groups] new group <tag>: N stops` (a short hash, not the code) and the nightly counts. Leaving forgets the member at once and takes back their votes on undecided questions (votes count only people still in the plan); the last organiser to leave hands over to the member who joined first, and a plan with no organiser makes the next joiner one; 60 days after the trip's last day everyone in the plan is "Guest", numbers and tokens are gone and comments are emptied. The stops stay (no personal data).

## Checks

- `tests/unit/groups/group-plan.test.ts`: the rules.
- `scripts/group-check.mjs` (smoke): codes (no occasion, the words, 00233, wrong, missing, used, held, outside Ghana, a takeover refused), reading without a token and with one, no phone in any answer or the server log, 401 and 403, asking, voting, comments, suggestions, settling, `plan_rev` conflicts, organisers, leaving (votes stop counting, hand-over to the next joiner), and the nightly job forgetting a plan 60 days after the trip.
- `tests/unit/groups/surprise.test.ts`: what the guest of honour's link shows before the day, on the day and after; settings and clues.
- `tests/unit/booking/partner-portal.test.ts`: the surprise line in a partner's notice, and none on a plain booking.
- `scripts/group-check.mjs` (smoke): the locked view, the guest of honour's link before and on the day, their number refused, clues and opening early, turning it off.
- The page is in the axe and Lighthouse runs (`AXE_EXTRA`, `LHCI_EXTRA` from `.group-page`), and so are a surprise's locked group page and its guest of honour's link, on the day and a month ahead (the group check writes all four to `.group-page`).
