# 67 Go hunts

Decisions [D383](../decisions/D383-go-hunts-rounds-or-a-town-with-two-views.md) (how it is played) and [D386](../decisions/D386-a-hunt-is-opened-for-one-group-and-found-by-a-word.md) (the first slice, #934). Manual: [39 Go hunts](../manual/39-go-hunts.md). Test plan: `docs/test-plans/hunts.md`.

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
