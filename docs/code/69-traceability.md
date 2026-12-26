# 69 Traceability: the one event log

Decisions D402 and D403 (#989, #990, #991). Everything that happens leaves one row in `activity_event`, written by `trace()`. Hosts and partners read their own in Settings → Activity, 82Brands reads all of it, and a booking's **History** is drawn from it. The starter's audit log ([04](04-audit-logging.md)) runs beside it until its callers have moved (#989, slice 5).

## Write an event

```ts
import { trace } from '../../../activity/server/utils/trace'

await trace({
  action: 'payment.received',                       // <what>.<happened>
  subject: { type: 'payment', id: reference },      // whose it is, and which booking's, are read from this
  facts: { amountPesewas: verified.amount, channel: verified.channel }
})
```

- **After the transaction**, as here, when the work matters more than its record: a failure is one line in the server log (`[trace] … not kept: <code>`), and nothing is thrown.
- **Inside it**, `trace(input, tx)`, when the record must be kept or lost with the change: a failure is thrown.
- **`userId`** when someone was signed in. Without it, a host's, partner's or sys-admin's route asks the session, once a request; elsewhere who did it comes from the way in: a job, a webhook, an AI agent (`/api/v1`, `/mcp`), else the guest.
- **`level: 'platform'`** keeps an event from the host. You can't ask for the opposite: an event reaches a tenant only when `trace()` finds whose it is.
- **`change`** for a setting or a field: `[{ field, before, after }]`. A field about a person, and any value that isn't a number, yes or no, a day or one of our own words, says only that it changed.

- **`at`** when it happened earlier than now. `tracePaymentIn()` writes a payment once, whichever of Paystack's notice, its retry or our own check gets there.

## What an event may hold

`layers/activity/shared/utils/activity.ts` is the whole rule, and `tests/unit/activity/activity.test.ts` gives it names, phones, emails, cards, addresses and notes in every place a caller could put them.

- `FACTS` names each fact and its kind: amount, count, word, slug, reference, id, day, time, yes or no. A key that isn't there is left out.
- `WORDS` are the states, channels and reasons our own code writes. A new status or reason code goes there, or it is left out.
- **Codes and references** are kept by the exact shapes our code makes, and a booking's or a payment's only when it is there: `trace()` looks. A business is kept by its id, never its address, which can be a person's name.
- **Never add a kind for text.** Words a person typed stay in their own table, where forgetting a guest can reach them. A public address made of lower-case words (a product's slug) can't be told from a name written in lower case, so never put anything typed in a `slug` fact.

## What each row says

| Column | What |
| --- | --- |
| `level` | `tenant` or `platform`. A tenant's row always has an organisation (a database check) |
| `kind` | booking, money, partner, message, product, settings, team, access, system: the filter, and what will decide how long it is kept (slice 3). From the action, `activityKind()` |
| `organization_id` | the host of the booking or product, else the organisation the event is about |
| `supplier_organization_id` | the partner, only for the actions in `PARTNER_SEES`; then `factsForPartner()` takes off every amount but a payout's |
| `actor_kind`, `actor_user_id`, `actor_organization_id`, `actor_ref` | user, partner, guest, agent, job or system; the person's id; the organisation whose route they used; the job or way in |
| `subject_type`, `subject_id` | what it is about. No id for a contact, an email or a guest, even hashed |
| `booking_id`, `booking_code`, `payment_reference`, `request_id`, `job_run_id`, `webhook_event_id` | the keys a story is pulled by. `webhook_event_id` is `payment_event.id` |
| `audit_id` | the audit row `logAuditEvent()` wrote beside it |

To pull a story in Supabase: `select at, action, actor_kind, facts from activity_event where booking_code = 'SNCH-7KQ2MD' order by at`; or by `payment_reference`, `request_id` or `job_run_id`.

## How the ids travel

`layers/activity/server/utils/traceContext.ts` keeps them for the length of a request or a job (`AsyncLocalStorage`), so no caller passes them.

- **Requests:** `layers/activity/server/plugins/traceRequests.ts` wraps the app's handler. A call the server makes to itself while drawing a page keeps the page's id.
- **Jobs:** `traceJobs()` wraps pg-boss's `work()` in `server/plugins/pgboss.ts`, before any layer registers a job, so a new job needs nothing.

## The booking's history

`bookingTimeline()` (`layers/activity/server/utils/bookingTimeline.ts`) reads the booking's events, the audit rows with no event (from before the log began, by the booking's code or id or its payments' references) and staff's notes. A message's own row in the ledger goes when the line about it is there (`withoutTwice()`). `BookingTimeline.vue` draws it; its words are in `activityWords.ts`. An action with no words of its own shows its last part, so give a new one words there.

## Settings → Activity

`GET /api/org/activity` (`layers/activity/server/api/org/activity.get.ts`) and its reader, `activityFeed.ts`; the page is `layers/activity/app/pages/admin/[tenant_slug]/settings/activity.vue`, and what both say is in `activityPage.ts`.

- **What may be read** is `mayRead()`, and the policies of migration 0127 say the same. Change one, change the other: `rls-cross-tenant.mjs` tries the policies, `activity-check.mjs` and `api-cross-tenant.mjs` the route.
- **Whose people are named** is `byItsOwn()`: the person acted for this organisation, or for none on its own event. `byPlatform` is 82Brands' staff outside the team they acted for. They decide the name shown and what the Who filter finds.
- **Names come from their own tables** when it is read, each asked for with this organisation's id, so a wrong id finds nothing.
- **Pages** go by the last row itself (`after=<id>`), not its time, which JavaScript cuts to the millisecond.
- **A new kind of event** needs words in `activityWords.ts` (and in `TO_PARTNER` when a partner reads it), and a new kind of subject a name in `namesFor()`.

## Checks

`tests/unit/activity/activity.test.ts`; `scripts/activity-check.mjs` (a booking booked, paid, answered, messaged, cancelled and forgotten, with every row read for personal data; the log refusing every insert while a booking is made); `scripts/rls-cross-tenant.mjs` (each organisation reads its own rows and columns, and writes none); `scripts/api-cross-tenant.mjs` (another organisation's activity, as a page and a file).

## Still to come (#989)

- **Slice 3:** append-only by the database, the daily digest, how long each kind is kept, who looked.
- **Slice 4:** System → Activity, the API, alerts.
- **Slice 5:** the callers of `logAuditEvent()` and the direct inserts into `audit_log` move over.
