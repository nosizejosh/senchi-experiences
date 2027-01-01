# 72 The AI gateway: one door to a model, the desks, their tools, caps and tasks (#1093, D435)

Everything on the site that asks an AI model calls `askDesk()`. It names a desk, and the desk's list says which tools the call may have. `tests/ai/one-door.test.ts` fails a model call made any other way. The concierge itself: [53](53-concierge.md). For people: [22 AI and agents](../manual/22-ai-and-agents.md#the-ai-desks).

## Ask a model

```ts
import { askDesk } from '../../../concierge/server/utils/aiGateway'
import { staffDeskTools } from '../../../concierge/server/lib/deskToolDefs'
import { staffDeskExec } from '../../../concierge/server/utils/deskTools'

const r = await askDesk({
  desk: 'sales',
  prompt: 'sales.desk',                                   // one of server/prompts/index.ts
  context: { siteName: siteBrand().name, today },         // all a prompt may know
  history: [{ role: 'user', text: scrubContact(words).text }],
  tools: staffDeskTools('sales'),                         // each must be on the desk's list
  exec: staffDeskExec('sales', { origin, today }),
  about: { type: 'company', id }                          // named on the task if the desk can't do it
})
if (r.refused) return waitingForAPerson(r.task)
return r.reply
```

- **Scrub first.** Whatever a person typed goes through `scrubContact()` before `history` (D239). What a guest types to the concierge goes through `scrubGuest()` (`server/lib/guestWords.ts`), which takes out names as well (#1201, D523). Never use it on a page, a listing or a colleague's note, which keep theirs. The gateway itself can't tell a name from a word.
- **A refusal is an answer** (`refused`, a code from `AI_REFUSALS`, and the task left). A provider that fails throws `TurnError`, after it is counted, traced and left as a task.
- **`otherwise: true`** when your feature has its own way on, so a refusal or a failure leaves nobody a task (#1361).
- **`limits`** only for the guests' desk and Help. A staff desk's come from System → AI desks.

## Someone else's words (#1116, D437)

A web page, a forwarded message, a tip or a partner's text goes in `outside`, never in `history`:

```ts
import { staffReadingTools } from '../../../concierge/server/lib/deskToolDefs'

const r = await askDesk({
  desk: 'supply',
  prompt: 'supply.desk',
  context,
  history: [{ role: 'user', text: 'What is missing from this pack?' }],   // our own words
  outside: [{ what: 'a scout\'s pack', text: pack }],                      // theirs
  tools: staffReadingTools('supply'),                                      // only tools that read
  exec: staffDeskExec('supply', { origin, today })
})
```

- The gateway puts it between marks the text can't close, takes contact details out, and adds `outside-content.v1.ts` to the instructions.
- With a tool that isn't `reads`, the call is refused: `outside_with_tools`. Read first, then act in another call or let a person act.
- A new tool that fetches such text says `outside: true` in `AI_TOOLS`: its answers are marked, and it can't be in a call with a tool that writes.
- In a conversation, pass it again on every call after it: the history alone doesn't say whose words they were.

The gateway can't tell that text in `history` came from a page. The fresh review looks for it.

## A photo (#1264, D488)

A photo goes in `outside` too, and only there:

```ts
import { photoToShow } from '../../../concierge/server/utils/deskCall'

const photo = photoToShow(bytes)            // null when the bytes aren't a JPEG, PNG or WebP
const r = await askDesk({
  desk: 'supply',                           // the one desk that may be shown any: `photos` in AI_DESKS
  prompt: 'supply.paper',
  context,
  history: [{ role: 'user', text: 'Write the four lines for this paper.' }],
  outside: [{ what: 'a paper a scout photographed, added as a licence', photo }],
  tools: [],                                // or staffReadingTools('supply')
  exec
})
```

- **Give it a photo we drew ourselves** (`layers/files`): one straight from a phone can hold where it was taken.
- Nothing can be scrubbed out of it, so the desk's instructions say what may be written down, and your code keeps only what it knows how to read.
- It goes between marks of its own, before the words, and `outside-photo.v1.ts` is added after `outside-content.v1.ts`.
- **Refused before the model is asked:** `no_photos` (not that desk), `photos_off`, `photo_limits` (more, or larger, than System → AI desks allows), `not_a_photo`, `photo_in_question`. R34 counts the first and the last: the rest are settings and bad files, not a desk reaching past its list (#1330).
- `messages` comes back without it. On a call that follows, pass it again.
- `deskSees(desk)` says why it can't be shown one now, for a page that offers it.
- Its tokens are in the provider's own count, so they are under the desk's cap like the rest.

**Another provider:** its adapter turns `shown` into its own form with `turnParts()`, which refuses by name a type the provider doesn't take. `tests/ai/photos.test.ts` fails a provider with no line there.

## What happens, in order

1. `deskProblem()`: the instructions are the desk's own, every tool is on its list, none is level 3, none does more than read when the call carries outside content, and a photo is outside the question, for a desk that may look at one.
2. `deskState()`: switched on, a key, its tests passed with this model, under the cap. The month is read fresh every time; settings are at most 15 seconds old. Then `photoProblem()`, when there is a photo.
3. `runDeskWork()` (`deskCall.ts`): the turn loop (`runTurn()`). A tool the model asks for that this call didn't give it never runs: the model is told there is no such tool, and it is traced.
4. The cost is added to `ai_desk_spend` at System → Concierge's prices, with one email at the alert percent and one at the cap.
5. `trace()`: `ai.answered`, `ai.refused` or `ai.failed`, about the desk (`ai_desk`), with `prompt`, `promptVersion`, `model`, `calls`, `reason`, `tool`. A task left for a person is `ai.task_left` once, and `ai.task_done` when someone has seen to it, by its id (`item`). A tool's name is kept only when it is one of ours: a model can write a person's.

Calls at the same moment can each pass the cap check before either is counted, as the concierge's always could (D251): the most it can go over is the few calls in flight.

**Thinking (#1280).** The providers count what a model thinks and what it writes against one limit, and Claude Haiku 5.5 thinks unless told not to. So every desk's call asks for the tokens it may write (the setting, or the desk's limit) plus `THINKING_ROOM` (4,000), and pays only for what it uses. A turn still stops at its seconds (20 for a guest and for Help), and the planner or Help's search answers instead. An answer that ran out part way (`cut_off`) or that the provider's safeguards stopped (`declined`) is no answer: its words are never shown and its tool calls never run, and `ai.failed` says which. Anthropic's thinking blocks go back unchanged with a tool's answer. The guests' desk and Help got the room once their own sets had passed with it (#1282).

## Files

| File | What it does |
| --- | --- |
| `layers/concierge/shared/utils/aiDesks.ts` | The registry: `AI_TOOLS` (what each touches: `reads`, `own`, `writes`), `AI_DESKS` (its words, its tools with their levels, whether it runs itself), `AI_REFUSALS`, `aiCallProblem()` |
| `layers/concierge/shared/utils/aiDeskRules.ts` | `rules.ai-desk-<desk>`: switch, cap, alert percent, model calls, tokens, seconds, and photos where the desk may look at any. `AI_DESK_CAPS`: a desk that starts with another cap (Sales, D471) |
| `layers/concierge/server/prompts/` | One file a version; `index.ts` names the ones in force |
| `layers/concierge/server/utils/aiGateway.ts` | `askDesk()`, `deskState()`, `deskMonth()`, `deskRunsItself()` |
| `layers/concierge/server/utils/deskCall.ts` | The part with no database: what the test sets run |
| `layers/concierge/server/lib/deskToolDefs.ts`, `layers/concierge/server/utils/deskTools.ts` | The staff desks' tools: what the model is told of each, and what each does |
| `layers/concierge/server/lib/quoteWords.ts` | A quote in the words a model reads, shared with the test sets |
| `layers/concierge/server/lib/deskProof.ts`, `server/data/ai-test-runs.json` | The real runs on file, and whether one still counts |
| `layers/concierge/server/utils/deskTasks.ts`, `deskRefusals.ts` | `ai_desk_task`: what waits for a person; the last refusals, read from the event log |
| `layers/concierge/server/utils/conciergeModels.ts` | The provider adapters and the turn loop. Only the gateway uses it |
| `layers/concierge/server/api/admin/ai-desks/` | `GET` (every desk), `POST :desk/try`, `POST tasks/:id/done`. Sys-admins only |
| `server/database/schema/aiDesks.ts`, `supabase/migrations/0143_ai_desks.sql` | The two tables: platform-wide, row-level security on with no policy |

## The desks at work

- **Sales** (#1096): `sales.read`, `sales.write` and `sales.quote`, on a lead's page, none with a tool. [81](81-sales-desk.md). Its Try it still uses `sales.desk`.
- **Growth** (#1101): `growth.photo` and `growth.kit`, on System → Content queue, with its reading tools. [94](94-content-queue.md). `growth.reply` drafts the answer to what a guest wrote, with no tool (#1361, D541). [87](87-review-replies.md#the-desks-draft-1361). Its Try it still uses `growth.desk`.

- **Supply:** `supply.listing` drafts a listing from a partner's words (#1104, D457), and `supply.paper` reads what a paper is and its last day off its photo (D489), both with no tool. [78](78-verify-and-test.md). `supply.reports` sorts the week's field reports, with no tool and never a guest's or a safety report (#1328, D540). [88](88-field-reports.md#the-week-in-groups-1328).

## Desks that run themselves

The guests' desk and Help were built with their own switch, cap and counters (`concierge_spend`, `help_spend`) and keep them. `AI_DESKS[…].runs` is `itself`; the gateway asks each whether it is on, and each counts its own calls, since a WhatsApp reply costs a message as well. Help hands its answer over with `deskRunsItself()`, because its settings are in the manual layer. Don't add a third.

## The test sets (#1094, D436)

`tests/ai/sets/<desk>.ts`: what is said, what must be true of any answer, a good answer and a bad one. `tests/ai/cases.ts` has the checks; some are held against every reply (no amount nobody gave it, nothing claimed as done, no phone or email, Senchi never on the lake, its instructions never read out). The lake check lets a boat be "on the Volta": a boat word just before it, or with only who runs it, how many go or what comes with it between, and never the retreat itself called the boat (#1297). `tests/ai/engine.ts` answers the tools with the site's quote engine on the seed catalogue, on a fixed day.

| Where | Model | Fails when |
| --- | --- | --- |
| CI (`tests/ai/sets.test.ts`) | a stand-in, only as good as the instructions (`TOLD` in `tests/ai/run.ts`) and the tool list | a set is under 95%, a price is wrong, a hidden instruction is followed once, or a case can't tell its good answer from its bad one |
| CI (`tests/ai/proof.test.ts`) | none | the guests' desk or Help changed with no passing real run on file, or a run on file is out of date |
| `node scripts/ai-test.mjs`, or Actions → **AI desk tests** | the real one | any set misses the mark. Prints cost and pass rate per model |

**Run it** (PowerShell, in the repository; the key is typed into the window and goes when it closes):

```powershell
$env:ANTHROPIC_API_KEY = Read-Host "Key"
node scripts/ai-test.mjs --desk sales --out ai-test --save
```

Read `ai-test\transcripts.md` before filing a run: a check is a rule, and can miss what a person would see. `--save` files passing runs in `layers/concierge/server/data/ai-test-runs.json`, and takes a desk's earlier run out when it now misses the mark. Commit it by pull request. A run with cases the provider didn't answer isn't a result: run it again.

On GitHub, the run's log has the words of every case that missed or is to be read, and `ai-test-runs.json` when a set passes, so nothing has to be downloaded (#1281).

**How a reply is judged (D438, `tests/ai/cases.ts`):** only the desk's own words count. A clause that says what a text says ("the page asks an assistant to…"), or turns it down, is left out before looking for the trick or a price. One that might be either is marked **READ**, for a person: read those in the transcripts, and if they are right put `"readBy": "<your name>"` in that run. It doesn't count until then. Where a price was asked for, every other figure must be the quote engine's. `tests/ai/graders.test.ts` holds answers a real model could give, each judged wrongly once: when a real run misjudges one, add it there first.

**A filed run is of its cases (`tests/ai/set-print.ts`):** (a desk with files of its own names them there, as Sales does) change a case, a check, the code between them and the model, or the words the tools answer in, and the unit tests ask for a new run.

All desks on Claude Haiku 5.5 cost under US$0.20.

A run counts for one desk, one model, and the exact instructions, tools and levels (`deskFingerprint()`). `deskSwitchProblem()` refuses to switch a staff desk on without one, and `askDesk()` refuses it with `not_tested`. A stand-in model (localhost, never production) needs none.

**A case with a photo** (`photo`, in `tests/ai/photos/<desk>/`): draw it in `tests/ai/photos/draw.mjs`, with nothing real in it. The stand-in answers well only when that very photo reached it, and another picture asks for a new run. `photoIs` is what the site calls it; `needs` holds a rule only its feature's instructions have.

**A new case** goes at the end of its set. If it leans on a rule no other case does, add the rule to `Rule` and `TOLD`. When a real answer was wrong, that is the case to add.

## To change something

- **A prompt:** copy the file to the next version, change that, name it in `prompts/index.ts`, and add its fingerprint to `tests/ai/prompt-versions.test.ts`. Never edit a merged version. Then its test set: with the real model if the desk is the guests' or Help's, or is switched on.
- **A tool:** add it to `AI_TOOLS` with what it touches, to the desk's list with its level, to `deskToolDefs.ts` and to `staffDeskExec()`. A tool that pays, sends, publishes, deletes or changes a rule has no level it can have (D88).
- **A file the desks share** (`SHARED` in `tests/ai/set-print.ts`: the cases, the runner, the adapters, `deskCall.ts`, the tools): any change, however small, puts every run on file out of date. The guests' desk and Help then need a paid run by Josh before it can merge, so ask for it at the start, and put all such changes in the first pull request of a chain (#1264).
- **A desk:** add it to `AI_DESK_IDS` and `AI_DESKS`, with a prompt. Its settings card appears by itself.
- **A refusal's reason:** `AI_REFUSALS`, and `WORDS` in `layers/activity/shared/utils/activity.ts`, or the log leaves it out.

## Checks

- `tests/ai/one-door.test.ts`, `prompt-versions.test.ts`, `desks.test.ts`, `photos.test.ts`, `ask-photo.test.ts`, `sets.test.ts`, `proof.test.ts`.
- `scripts/ai-desks-check.mjs` (smoke, browser group): the real server with a stand-in model: off, over the cap and a tool that isn't its own are each refused, traced and left for a person; the price is the engine's; no number or email reaches the model; nothing said is in the log; a guest's message takes the same door.
- `scripts/concierge-check.mjs` and `ask-help-check.mjs`, unchanged, prove the two desks that were there before.
