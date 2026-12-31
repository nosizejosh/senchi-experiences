# 73 The pipeline

Leads 82Brands is trying to win, and how long a quote takes (#1095, D439, D440). Everything is in `layers/pipeline/`; the manual page is [73 The pipeline](../manual/73-pipeline.md), the test plan `docs/test-plans/pipeline.md`.

The AI Sales desk's research cards, drafts and batches are in [81](81-sales-desk.md).

## Tables (migration 0144)

| Table | What |
| --- | --- |
| `pipeline_lead` | Kind, name, contact's name and role, stage and since when, value, source, owner, next step, its day and when either last changed, notes, and the Company it became (`account_id` with that host's id, a same-organisation foreign key) |
| `pipeline_quote` | A booking linked to a lead (a booking once at most), `asked_at` and `quoted_at`, the first quote |

`organization_id` is always the platform organisation, set by the server. RLS is on with no policy: nobody reads a row through the database, and every route asks `requireSysAdmin()`.

A name is used once per kind, whatever its capitals. A contact is a person's name at work: never in a log, an audit row or an event.

## The rules: `layers/pipeline/shared/utils/`

| File | What |
| --- | --- |
| `pipeline.ts` | Kinds and stages with their words, `leadProblem()`, `nextState()` (late, none, soon, set, over), `daysWithoutNext()`, `quoteHours()`, `measuresOf()` |
| `pipelineCsv.ts` | `readLeadCsv()`: columns by name, the tracker's kinds and stages in ours, each skipped row with why |
| `pipelineRules.ts` | The settings, `rules.pipeline` |

## The server: `layers/pipeline/server/utils/leads.ts`

- `changeLead()` writes only the fields sent, under the lead's lock, so two open pages don't undo each other. `next_changed_at` moves only with the step or its day; `stage_at` only with the stage.
- `winAsCompany()` makes the Company with `saveAccount()` ([52](52-companies-and-invoices.md)) while it holds the lead's row (`for update nowait`), so a second tap is refused, not made twice. A Company made just before the lead's own save failed is found by its name on the next try (409 with its id), and linked. The rate card is `POST /api/host/:slug/companies/:id/cards`, called by the page.
- `linkQuote()` takes a booking that is a request or has been quoted. `askedAt`: a time, `null` for the booking's own, or left out to keep what a linked one has.
- `keepQuoteTimes()` runs every minute (`pipeline.quotes`) and when a quote is linked. It locks the leads before their quotes, as `linkQuote()` does, keeps the earlier of `booking.quoted_at` and the event log's first `booking.quoted`, and moves the lead when the quote was sent after its stage was last chosen.
- `pipelineMeasures()` is the one place R13 and R14 are worked out; #1087 reads it.
- Every change calls `trace()` at the platform's level ([69](69-traceability.md)): the stage, the amounts and that a field changed, never its words.

## Routes (sys-admins)

| Route | What |
| --- | --- |
| `GET`, `POST /api/admin/pipeline` | every lead with owners and measures; add one |
| `GET`, `PATCH /api/admin/pipeline/:id` | one lead, its quotes and the requests no lead has; change fields |
| `POST /api/admin/pipeline/:id/company` | won, as a new Company or one the host has |
| `POST /api/admin/pipeline/:id/quotes`, `DELETE …/quotes/:code` | link a quote or correct when they asked; take it off |
| `POST /api/admin/pipeline/import` | read a CSV; add its leads only with `confirm` |

## Checks

`scripts/pipeline-check.mjs` (smoke, company group; also axe on the pages at both widths), `tests/unit/pipeline/pipeline.test.ts`, the pipeline's rows in `rls-cross-tenant.mjs` and lines in `api-cross-tenant.mjs`, and the plain user's 403 and 404 in the smoke test.
