# 68 People around

Decisions [D384](../decisions/D384-people-around-meets-round-something-to-do.md) (what it is), [D387](../decisions/D387-people-around-off-by-default-and-only-tables.md) (the first slice, #935), [D388](../decisions/D388-a-table-says-little-before-the-yes.md) (what a table says before the yes), [D409](../decisions/D409-a-chat-after-a-yes-with-block-and-report.md) (the chat, block, report, #982) and [D410](../decisions/D410-people-around-writes-to-guests-twice.md) (the two messages). Manual: [40 People around](../manual/40-people-around.md). Test plan: `docs/test-plans/people-around.md`.

| What | Where |
| --- | --- |
| Tables `around_person`, `around_table`, `around_ask` (migration 0121), `around_message`, `around_block`, `around_report` (0129) | `server/database/schema/around.ts`. RLS on, no policy: a host and a partner never read who uses it |
| What can be a table, when a number shows, the days, a first name, the 18-and-over words | `layers/around/shared/utils/around.ts` (pure) |
| The settings: 82Brands' (`rules.people-around`) and a host's (`rules.people-around-stays`) | `layers/around/shared/utils/aroundRules.ts` |
| Who has it (`notOffered()`), who is hidden (`hiddenPeople()`) and who is kept apart (`blockedPairs()`) | `layers/around/server/utils/aroundPeople.ts` |
| What they see (`aroundView()`), what they do (`aroundAct()`) | `layers/around/server/utils/aroundData.ts` |
| The chat (`chatView()`, `chatAct()`, `chatsOf()`); what is taken out of a message (`cleanChat()`) | `layers/around/server/utils/aroundChat.ts`; `layers/around/shared/utils/aroundChat.ts` |
| Reports: telling the team (`sendReportAlerts()`), reading and settling | `layers/around/server/utils/aroundReports.ts` |
| The two messages (`sendAroundNews()`), their words | `layers/around/server/utils/aroundTell.ts`; `layers/around/shared/utils/aroundNews.ts` |
| Jobs `around.forget` (nightly), `around.tell`, `around.reports` (at once, and every ten minutes) | `layers/around/server/plugins/around.ts` |
| Forgetting (on request, nightly `around.forget`) and a guest's own copy | `layers/around/server/utils/aroundForget.ts`, called by `guestData.ts` |
| The pages | `/around/<booking code>?token=`: `pages/around/[code]/index.vue`, `AroundOff`, `AroundBubbles`, `AroundTable`, `AroundOpenSheet`, `AroundChats`, `useAround()`; `/around/<code>/chat/<id>?token=`: `pages/around/[code]/chat/[chat].vue`, `AroundReport`, `useAroundChat()`; System → People around |
| The way in | `aroundOnBooking()` in the booking's own answer, null unless it's on and this trip can have it |

## Routes

| Route | Who |
| --- | --- |
| `GET /api/bookings/:code/around?token=` | the booking's own signed link; 404 for a wrong code or token |
| `POST /api/bookings/:code/around` `{ token, act }` | the same: `on`, `off`, `ups`, `open`, `close`, `ask`, `withdraw`, `answer` |
| `GET /api/bookings/:code/around/chats/:chat?token=` | the same link, for one of its two people; 404 for anybody else |
| `POST /api/bookings/:code/around/chats/:chat` `{ token, act }` | the same: `say`, `read`, `block`, `report` |
| `GET /api/admin/around/reports`, `GET …/:id` | sys-admins; the list has no words, and opening one is in the event log |
| `POST /api/admin/around/reports/:id` `{ outcome, note }` | sys-admins with two-step sign-in, once it has been opened |

## Things to keep

- **`seenAs()` and `card()` are all one guest is given of another,** and are built field by field (a unit test reads their source). A new field there is a decision.
- **Everything exact about a table is in `TableCard.told`** and, for where to meet, `MyAsk.meet`: null for anyone but whoever opened it and whoever they said yes to (D388). Four quieter things would tell too: `MyAsk.what` names the thing only after a yes; tables are sorted by the part of the day; a table goes by its part of the day, not its time (`stillTime()`); and a stranger's seats left ignore how full the partner is. A guest's own data copy follows the same rule. `around-check.mjs` searches every answer that a stranger, someone waiting and someone refused were sent.
- **Nothing is copied from the booking** but the day a table was on when someone asked (`for_date`), to say when it moves. Days, status, occasion, region, the stop's time and partner are read each time, so a move or a cancellation needs no code here.
- **The live site needs two settings:** `open` and `lawyer` (`aroundOpen()`). It fails shut where the site's name for itself is missing.
- **A chat is an ask that has had a yes** (`first_yes_at`, never cleared, so asking again takes no chat away). It is open while the yes, the table and its stop stand and both are around; `sidesOf()` is the one place that says so. Closed, it gives a first name and what was said, never the other's trip or the table, which may have moved since.
- **Everything that takes someone away reads the same to the other:** `gone`. A new reason must not get words of its own, or it tells who blocked or reported whom. The same for `hidden` on their own page.
- **`cleanChat()` runs before anything is kept.** Never log or store what a guest typed.
- **Hidden and blocked are by `keysOf()`,** keyed hashes of the number and the email, kept on the block and the report: a trip by either alone is covered, and being forgotten undoes neither. Counts and a no still go by `Trip.contact`. A block frees the seat between the two, and keeps them from one table (`seated()`, `seatedAt()`).
- **`hides` is false** on a report by someone whose last one about the same person came to nothing.
- **An ask with a report waiting isn't deleted:** `forgetOldAround()` leaves it, and `reportWaitingOn()` refuses a request to be forgotten until it is read. The monthly retention, two years on, doesn't look.
- **A message id is made on the phone,** so a send tried again is one message.
- **`COUNT_FLOOR` is 3** and not a setting: one or two would say who.
- **One person is one number or email** (`Trip.contact`), however many trips: for the count, for a no (`saidNoTo()`), and so nobody asks at their own table. It never leaves the server.
- **Never a host's own product, nor one by a partner they sleep at** (`canBeTable()`): it says where they are staying. The region comes from the trip's own standing stops, through the town list; a town is never sent.
- **Read settings and hosts before the transaction,** and give `tx` to everything inside it: a second connection there can use up the pool.
- **`aroundOnBooking()` never throws:** the booking's page must open whatever happens here.
- In `useAround()` the hooks come before its `await`: after one, Vue never runs them.
- **Locks:** a guest's own row, then the table's, then the ask's. Opening, asking and answering take them in that order; the chat takes both people's rows (shared, by id), then the ask's.
- **Seats** count only people who still have it on, so a cancelled trip gives its seat back without a job.
- New words in the dialog mean a new `ADULT_VERSION`.

## Checks

`tests/unit/around/around.test.ts` and `around-chat.test.ts`; `scripts/around-check.mjs` (the server: who has it, tables, the chat, block, report and the queue, the messages, what one guest is never sent of another, forgetting) and `scripts/around-flow-check.mjs` (a browser, axe at each step, an admin reading a report).
