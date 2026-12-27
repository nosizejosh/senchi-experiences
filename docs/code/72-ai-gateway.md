# 72 The AI gateway: one door to a model, the desks, their tools, caps and tasks (#1093, D435)

Everything on the site that asks an AI model calls `askDesk()`. It names a desk, and the desk's list says which tools the call may have. `tests/ai/one-door.test.ts` fails a model call made any other way. The concierge itself: [53](53-concierge.md). For people: [22 AI and agents](../manual/22-ai-and-agents.md#the-ai-desks).

## Ask a model

```ts
import { askDesk } from '../../../concierge/server/utils/aiGateway'
import { staffDeskExec, staffDeskTools } from '../../../concierge/server/utils/deskTools'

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

- **Scrub first.** Whatever a person typed goes through `scrubContact()` before `history` (D239). The gateway can't tell a name from a word.
- **A refusal is an answer** (`refused`, a code from `AI_REFUSALS`, and the task left). A provider that fails throws `TurnError`, after it is counted, traced and left as a task.
- **`limits`** only for the guests' desk and Help. A staff desk's come from System → AI desks.

## What happens, in order

1. `deskProblem()`: the instructions are the desk's own, every tool is on its list, none is level 3.
2. `deskState()`: switched on, a key, under the cap. The month is read fresh every time; settings are at most 15 seconds old.
3. `runDeskWork()` (`deskCall.ts`): the turn loop (`runTurn()`). A tool the model asks for that this call didn't give it never runs: the model is told there is no such tool, and it is traced.
4. The cost is added to `ai_desk_spend` at System → Concierge's prices, with one email at the alert percent and one at the cap.
5. `trace()`: `ai.answered`, `ai.refused` or `ai.failed`, about the desk (`ai_desk`), with `prompt`, `promptVersion`, `model`, `calls`, `reason`, `tool`. A tool's name is kept only when it is one of ours: a model can write a person's.

Calls at the same moment can each pass the cap check before either is counted, as the concierge's always could (D251): the most it can go over is the few calls in flight.

## Files

| File | What it does |
| --- | --- |
| `layers/concierge/shared/utils/aiDesks.ts` | The registry: `AI_TOOLS` (what each touches: `reads`, `own`, `writes`), `AI_DESKS` (its words, its tools with their levels, whether it runs itself), `AI_REFUSALS`, `aiCallProblem()` |
| `layers/concierge/shared/utils/aiDeskRules.ts` | `rules.ai-desk-<desk>`: switch, cap, alert percent, model calls, tokens, seconds |
| `layers/concierge/server/prompts/` | One file a version; `index.ts` names the ones in force |
| `layers/concierge/server/utils/aiGateway.ts` | `askDesk()`, `deskState()`, `deskMonth()`, `deskRunsItself()` |
| `layers/concierge/server/utils/deskCall.ts` | The part with no database: what the test sets run |
| `layers/concierge/server/utils/deskTools.ts` | The staff desks' tools: the concierge's reading ones and `open_task` |
| `layers/concierge/server/utils/deskTasks.ts`, `deskRefusals.ts` | `ai_desk_task`: what waits for a person; the last refusals, read from the event log |
| `layers/concierge/server/utils/conciergeModels.ts` | The provider adapters and the turn loop. Only the gateway uses it |
| `layers/concierge/server/api/admin/ai-desks/` | `GET` (every desk), `POST :desk/try`, `POST tasks/:id/done`. Sys-admins only |
| `server/database/schema/aiDesks.ts`, `supabase/migrations/0143_ai_desks.sql` | The two tables: platform-wide, row-level security on with no policy |

## Desks that run themselves

The guests' desk and Help were built with their own switch, cap and counters (`concierge_spend`, `help_spend`) and keep them. `AI_DESKS[…].runs` is `itself`; the gateway asks each whether it is on, and each counts its own calls, since a WhatsApp reply costs a message as well. Help hands its answer over with `deskRunsItself()`, because its settings are in the manual layer. Don't add a third.

## To change something

- **A prompt:** copy the file to the next version, change that, name it in `prompts/index.ts`, and add its fingerprint to `tests/ai/prompt-versions.test.ts`. Never edit a merged version.
- **A tool:** add it to `AI_TOOLS` with what it touches, to the desk's list with its level, and to `deskTools.ts`. A tool that pays, sends, publishes, deletes or changes a rule has no level it can have (D88).
- **A desk:** add it to `AI_DESK_IDS` and `AI_DESKS`, with a prompt. Its settings card appears by itself.
- **A refusal's reason:** `AI_REFUSALS`, and `WORDS` in `layers/activity/shared/utils/activity.ts`, or the log leaves it out.

## Checks

- `tests/ai/one-door.test.ts`, `prompt-versions.test.ts`, `desks.test.ts`.
- `scripts/ai-desks-check.mjs` (smoke, browser group): the real server with a stand-in model: off, over the cap and a tool that isn't its own are each refused, traced and left for a person; the price is the engine's; no number or email reaches the model; nothing said is in the log; a guest's message takes the same door.
- `scripts/concierge-check.mjs` and `ask-help-check.mjs`, unchanged, prove the two desks that were there before.
