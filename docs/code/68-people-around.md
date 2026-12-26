# 68 People around

Decisions [D384](../decisions/D384-people-around-meets-round-something-to-do.md) (what it is), [D387](../decisions/D387-people-around-off-by-default-and-only-tables.md) (the first slice, #935) and [D388](../decisions/D388-a-table-says-little-before-the-yes.md) (what a table says before the yes). Manual: [40 People around](../manual/40-people-around.md). Test plan: `docs/test-plans/people-around.md`.

| What | Where |
| --- | --- |
| Tables `around_person`, `around_table`, `around_ask` | `server/database/schema/around.ts`, migration 0121. RLS on, no policy: a host and a partner never read who uses it |
| What can be a table, when a number shows, the days, a first name, the 18-and-over words | `layers/around/shared/utils/around.ts` (pure) |
| The settings: 82Brands' (`rules.people-around`) and a host's (`rules.people-around-stays`) | `layers/around/shared/utils/aroundRules.ts` |
| Who has it (`notOffered()`), what they see (`aroundView()`), what they do (`aroundAct()`) | `layers/around/server/utils/aroundData.ts` |
| Forgetting (on request, nightly `around.forget`) and a guest's own copy | `layers/around/server/utils/aroundForget.ts`, called by `guestData.ts` |
| The page | `/around/<booking code>?token=`: `pages/around/[code].vue`, `AroundOff`, `AroundBubbles`, `AroundTable`, `AroundOpenSheet`, `useAround()` |
| The way in | `aroundOnBooking()` in the booking's own answer, null unless it's on and this trip can have it |

## Routes

| Route | Who |
| --- | --- |
| `GET /api/bookings/:code/around?token=` | the booking's own signed link; 404 for a wrong code or token |
| `POST /api/bookings/:code/around` `{ token, act }` | the same: `on`, `off`, `ups`, `open`, `close`, `ask`, `withdraw`, `answer` |

## Things to keep

- **`seenAs()` and `card()` are all one guest is given of another,** and are built field by field (a unit test reads their source). A new field there is a decision.
- **Everything exact about a table is in `TableCard.told`** and, for where to meet, `MyAsk.meet`: null for anyone but whoever opened it and whoever they said yes to (D388). Four quieter things would tell too: `MyAsk.what` names the thing only after a yes; tables are sorted by the part of the day; a table goes by its part of the day, not its time (`stillTime()`); and a stranger's seats left ignore how full the partner is. A guest's own data copy follows the same rule. `around-check.mjs` searches every answer that a stranger, someone waiting and someone refused were sent.
- **Nothing is copied from the booking** but the day a table was on when someone asked (`for_date`), to say when it moves. Days, status, occasion, region, the stop's time and partner are read each time, so a move or a cancellation needs no code here.
- **`REPORTS_BUILT`** keeps the live site off whatever the switch says. Slice 2 turns it on, with Josh's review.
- **`COUNT_FLOOR` is 3** and not a setting: one or two would say who.
- **One person is one number or email** (`Trip.contact`), however many trips: for the count, for a no (`saidNoTo()`), and so nobody asks at their own table. It never leaves the server.
- **Never a host's own product, nor one by a partner they sleep at** (`canBeTable()`): it says where they are staying. The region comes from the trip's own standing stops, through the town list; a town is never sent.
- **Read settings and hosts before the transaction,** and give `tx` to everything inside it: a second connection there can use up the pool.
- **`aroundOnBooking()` never throws:** the booking's page must open whatever happens here.
- In `useAround()` the hooks come before its `await`: after one, Vue never runs them.
- **Locks:** a guest's own row, then the table's. Opening, asking and answering all take them in that order.
- **Seats** count only people who still have it on, so a cancelled trip gives its seat back without a job.
- New words in the dialog mean a new `ADULT_VERSION`.

## Checks

`tests/unit/around/around.test.ts`; `scripts/around-check.mjs` (the server: who has it, tables, what one guest is never sent of another, forgetting) and `scripts/around-flow-check.mjs` (a browser, axe at each step).
