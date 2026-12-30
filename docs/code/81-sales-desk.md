# 81 The Sales desk

The AI Sales desk's work on 82Brands' pipeline (#1096, D471 to D473): it reads pages a person pastes, drafts messages and quotes into the approvals inbox, and proposes who to write to next. It sends nothing. The gateway is [72](72-ai-gateway.md), the pipeline [73](73-pipeline.md), the inbox [76](76-playbooks.md#the-approvals-inbox); the manual page is [73 The pipeline](../manual/73-pipeline.md#the-sales-desk).

## Files

| File | What it does |
| --- | --- |
| `layers/pipeline/shared/utils/salesDesk.ts` | Pure: what a pasted page may be, `readCard()`, `readMessages()`, `priceProblem()`, `draftProblem()`, the name marks, `followUpDue()` |
| `layers/pipeline/shared/utils/salesDeskRules.ts` | Its settings, `rules.sales-desk` |
| `layers/pipeline/server/lib/salesDeskWork.ts` | What the model is asked, word for word, and its tools. No database, so the test set asks the same |
| `layers/pipeline/server/utils/salesDesk.ts` | Reading, drafting, the lead's page, the hourly look, the batch |
| `layers/pipeline/server/utils/salesDeskQuote.ts` | `priceRequest()`: a linked request priced by the engine now |
| `layers/pipeline/server/utils/salesDeskApproval.ts` | The inbox's kind `sales_draft`: `look`, `edit`, `act`, `outcome` |
| `layers/pipeline/app/components/SalesDesk*.vue` | The card on the lead's page, and Look now on the pipeline |
| `layers/concierge/server/prompts/sales-{read,write,quote}.v1.ts` | Its instructions |

Outside the desk's own files, each in the one place its page says to add to: the kind in `layers/rules/server/approvals/kinds.ts`, the prompts in `prompts/index.ts`, and its cap in `aiDeskRules.ts` (`AI_DESK_CAPS`).

## Tables

82Brands' own, tied to a lead of the same organisation, row-level security on with no policy.

| Table | What |
| --- | --- |
| `sales_card` | One a lead: each fact, the few words it rests on, its page's address; `version` counts readings. Never the page |
| `sales_draft` | `kind` (approach, follow_up, quote), `about` (what it is for), its messages with when each was sent, a quote's figures, `status`, its approval. One live draft for each kind and `about`, by a unique index |
| `sales_batch` | A week a batch was proposed in, with the counts and the leads |

`about` is `approach`, the time the due step was set (`next_changed_at`), or the booking's id. So a step set again is a new draft, and the same step never two.

## The three calls

| Prompt | Given | Tools |
| --- | --- | --- |
| `sales.read` | the pages, as `outside` | none |
| `sales.write` | the card and the last message sent, as `outside` | none |
| `sales.quote` | the card, as `outside` | `price_plan`, which answers with this request's own price whatever it is asked |

Then code, never the model, decides what is kept:

- `readCard()` keeps a fact when its quote is on the page it names, and drops one with a name, a number or an email.
- `draftProblem()` holds the messages to the count, the length, no contact details, no gap left, and `priceProblem()`. Broken once, the desk is told why and asked again. Twice, the draft is thrown away, and a person has a task.

## A draft's states

| State | How it ends |
| --- | --- |
| `writing` | Written, failed, or, cut off by a stop, taken up again after 10 minutes |
| `written` | In the inbox: approved, declined, run out. The last two can be asked for again. Not in the inbox after a stop: the next look puts it there |
| `ready` | Copied and sent by a person. A quote whose price moved can't be copied |
| `failed` | A person has the task. Asked for by hand, it is tried again; the hourly look leaves it |
| `dropped` | Written again, or a newer step fell due |

Only `salesDeskApproval.ts` sets `ready`.

## The hourly look

`pipeline.sales-desk`, at 27 minutes past, and `POST /api/admin/sales-desk/look`. Switched off, it returns at once: no task, no refusal in the log. On, in order: drafts a stop kept out of the inbox; quotes for linked requests, the longest wait first; follow-ups due (a step today or before, or none for longer than R13's days), not while approved messages of a first contact are still to send; the week's batch. At most `aLook` drafts. At its cap, each piece of work is refused by the gateway once and becomes a task.

## Routes (sys-admins)

| Route | What |
| --- | --- |
| `GET /api/admin/pipeline/:id/sales-desk` | The card, the drafts with names filled in, what can be asked for |
| `POST …/sales-desk/read` | `{ pages: [{ url, text }] }` |
| `POST …/sales-desk/draft` | `{ kind, code?, again? }` |
| `POST …/sales-desk/drafts/:draft/ask`, `/sent` | Ask for the yes again; `{ message }` was sent |
| `POST /api/admin/sales-desk/look` | Look now: 202 with the job |

Approve and change are the inbox's own routes, with two-step sign-in.

## Checks

- `tests/unit/pipeline/sales-desk.test.ts`; "a yes does what was shown" in `one-way-doors.test.ts`; `tests/ai/sets/salesWork.ts` in the Sales desk's test set.
- `scripts/sales-desk-check.mjs` (smoke, company group), with a stand-in model that breaks each rule in turn; also axe on the page at both widths.
- **Before it can be switched on,** its test set has to pass with the real model and be filed ([72](72-ai-gateway.md#the-test-sets-1094-d436)).
