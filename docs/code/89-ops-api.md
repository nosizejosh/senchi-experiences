# 89 The ops API: a narrow door for desks outside the app

Decisions D497 and D498 (#1092). The layer is `layers/ops/`; the tables are in `server/database/schema/ops.ts`. The manual page is [89 Ops access](../manual/89-ops-access.md), the test plan `docs/test-plans/ops-access.md`.

## Calling it

A token from System → Ops access goes in one header, on every call:

```
POST /api/ops/read_atlas
Authorization: Bearer ops_…
Content-Type: application/json

{ "area": "Senchi to Akosombo", "stage": "heard", "limit": 20 }
```

| Door | What |
| --- | --- |
| `GET /api/ops` | Whose token it is, and its tools with the JSON Schema each takes |
| `POST /api/ops/:tool` | One call: arguments as JSON, the answer as JSON |
| `/api/ops/mcp` | The same tools over MCP (Streamable HTTP, `protocol.ts`, [31](31-public-api.md)). The token on every message, one message a POST; only its own tools are listed |

| Status | Why |
| --- | --- |
| 400 | `data.problem` names the argument, never what was in it |
| 401 | No token, or one that opens nothing: wrong, run out, revoked, or its maker is no longer a sys-admin |
| 403 | `data.why`: `switched_off`, or `not_its_tool` |
| 409, 422 | What the pipeline or the atlas says itself, or as much waits as a page shows |
| 429 | `data.why`: `too_many` a minute, or `over_cap` for the day. Or 20 wrong tokens in a minute from one address |

## The tools

| Tool | Asks | Never gives |
| --- | --- | --- |
| `read_rules` | `theRulebook()` | who owns a rule |
| `read_measures` | `latestMeasures()` | which company or partner a figure is of: `BUSINESS` |
| `read_statuses` | `controlRoomWeek()` | any business's name (`businessesOut()`), or a risk's words |
| `read_pipeline` | `listLeads()` | contact, role, source, next step's words, notes, owner; an organiser's name |
| `read_atlas` | `atlasOffice()` | pin, and whether there is a contact |
| `read_tasks` | `waitingTasks()` of its own desk, and its drafts, by title | a note, another desk's, or one the app left: those can name a lead |
| `read_asks` | `asksForDesks()` (#1111) | who asked, and what fewer than the setting wanted. Empty while atlas leads are off |
| `create_draft` | inserts `ops_draft` | |
| `create_task` | `leaveTask()` | |
| `create_lead` | `addLead()` | |
| `create_atlas_entry` | `addEntry()` with source `lead`; 409 for one we have (`notKnown()`) | |
| `propose_atlas_lead` | `proposeFromDesk()`: a lead to say yes or no to, in System → Atlas leads ([77](77-atlas.md#leads-1111-d499-d500)). 409 for one we have or were asked about, or while they are off | |

## Files

| File | What it does |
| --- | --- |
| `shared/utils/opsTools.ts` | The list: each tool, whether it reads or leaves, its words. A token's state |
| `shared/utils/opsRules.ts` | Its settings, `rules.ops-api` |
| `server/ops/args.ts` | What each takes, once, for both doors. Strict |
| `server/ops/reads.ts`, `leave.ts` | What each does. The first changes nothing; the second only adds |
| `server/ops/mcp.ts` | The tools as MCP describes them |
| `server/utils/opsCall.ts` | `requireOpsCaller()`, `opsCall()`: the order everything is checked in; the last look for contacts |
| `server/utils/opsTokens.ts` | Making, finding, counting and revoking a token |
| `server/utils/opsDrafts.ts` | What a person does with a draft; the nightly clear-out |

## Routes for the page (sys-admins)

`GET /api/admin/ops`; `POST /api/admin/ops/tokens` (two-step sign-in, the only answer with a token in it); `POST …/tokens/:id/revoke`; `POST …/drafts/:id/done` `{ as: 'used' | 'dropped' }`.

## A new tool

1. Its line in `OPS_TOOLS`, its shape in `OPS_ARGS`, its function in `reads.ts` or `leave.ts`, its line in `RUN`.
2. A reading names each field it passes on. Ask of each: did somebody type it, and could it name a person?
3. One that leaves something writes the first state itself, and adds to one table. If a person isn't the next one to act, it doesn't belong here (D497).
4. `ops.test.ts` lists the tools and the functions they use; `ops-check.mjs` needs its line in `CALLS`, with a secret planted for a reading.

A token never gains a tool: make another.

## What comes after

- A lead has no next step, so it counts in R13 from the day it is added, and turns it red if nobody takes it up. The Sales desk's weekly batch can name it (D473); it drafts nothing to it until a person moves it on.
- An unexpected error is logged by the database's code alone: its message quotes what was being saved.

## What happened

`trace()` writes `ops.called`, `.refused` and `.failed` (desk, token's id, tool, reason: `OPS_REFUSALS`, `bad_arguments`, `no_such_tool`, `declined`), `.token_made`, `.token_revoked`, `.draft_left`, `.draft_used`, `.draft_dropped`. All of `ops.` is 82Brands' alone. What a call adds is traced by its own layer too (`pipeline.lead_added`), by an agent whose way in is `ops`.

## Checks

`tests/unit/ops/ops.test.ts`; `scripts/ops-check.mjs` (smoke, admin group), which also draws the page at both widths with axe (`SHOTS=<folder>`).
