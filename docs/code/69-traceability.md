# 69 Traceability: the one event log

Decisions D402, D403, D425, D426 and D427 (#989, #990, #991, #1035, #1036, #1037). Everything that happens leaves one row in `activity_event`, written by `trace()`. Hosts and partners read their own in Settings → Activity, 82Brands reads all of it, and a booking's **History** is drawn from it. The starter's audit log stopped with #1037: nothing writes `audit_log`, and its rows are kept to read.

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

- **`words`** for what someone typed or a provider answered: `{ about, reason, error }`. They go to `activity_words`, never into the event: a table that can be changed, whose rows go with their event. A `reason`, `why`, `error`, `failure`, `stop` or `company` given as a fact goes there by itself when it isn't one of our words (`wordsBeside()`). Email addresses and phone numbers are masked.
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
| `kind` | booking, money, partner, message, product, settings, team, access, system: the filter, and how long it is kept (`activityClass()`). From the action alone, `activityKind()`: a new first part (`trail.`) goes in `KIND_OF`; one that says an amount goes under money, or on the list in `activity-log.test.ts` |
| `organization_id` | the host of the booking or product, else the organisation the event is about |
| `supplier_organization_id` | the partner, only for the actions in `PARTNER_SEES`; then `factsForPartner()` takes off every amount but a payout's |
| `actor_kind`, `actor_user_id`, `actor_organization_id`, `actor_ref` | user, partner, guest, agent, job or system; the person's id; the organisation whose route they used; the job or way in |
| `subject_type`, `subject_id` | what it is about. No id for a contact, an email or a guest, even hashed |
| `booking_id`, `booking_code`, `payment_reference`, `request_id`, `job_run_id`, `webhook_event_id` | the keys a story is pulled by. `webhook_event_id` is `payment_event.id` |
| `written_at` | when it was written, by the database's clock: the trigger sets it. `at` can be earlier |
| `audit_id` | the old audit log's row written beside it, before #1037. It stays: the seals are over it |

To pull a story in Supabase: `select at, action, actor_kind, facts from activity_event where booking_code = 'SNCH-7KQ2MD' order by at`; or by `payment_reference`, `request_id` or `job_run_id`.

## How the ids travel

`layers/activity/server/utils/traceContext.ts` keeps them for the length of a request or a job (`AsyncLocalStorage`), so no caller passes them.

- **Requests:** `layers/activity/server/plugins/traceRequests.ts` wraps the app's handler. A call the server makes to itself while drawing a page keeps the page's id.
- **Jobs:** `traceJobs()` wraps pg-boss's `work()` in `server/plugins/pgboss.ts`, before any layer registers a job, so a new job needs nothing. `paceJobs()` beside it sets how often each queue is asked for work (D465).

## The booking's history

`bookingTimeline()` (`layers/activity/server/utils/bookingTimeline.ts`) reads the booking's events with the words beside them, the old audit log's rows with no event (from before the log began, by the booking's code or id or its payments' references) and staff's notes. A message's own row in the ledger goes when the line about it is there (`withoutTwice()`). `BookingTimeline.vue` draws it; its words are in `activityWords.ts`. An action with no words of its own shows its last part, so give a new one words there.

## Settings → Activity

`GET /api/org/activity` (`layers/activity/server/api/org/activity.get.ts`) and its reader, `activityFeed.ts`; the page is `layers/activity/app/pages/admin/[tenant_slug]/settings/activity.vue`, and what both say is in `activityPage.ts`.

- **What may be read** is `mayRead()`, and the policies of migration 0127 say the same. Change one, change the other: `rls-cross-tenant.mjs` tries the policies, `activity-check.mjs` and `api-cross-tenant.mjs` the route.
- **Whose people are named** is `byItsOwn()`: the person acted for this organisation, or for none on its own event. `byPlatform` is 82Brands' staff outside the team they acted for. They decide the name shown and what the Who filter finds.
- **Names come from their own tables** when it is read, each asked for with this organisation's id, so a wrong id finds nothing.
- **Pages** go by the last row itself (`after=<id>`), not its time, which JavaScript cuts to the millisecond.
- **A new kind of event** needs words in `activityWords.ts` (and in `TO_PARTNER` when a partner reads it), and a new kind of subject a name in `namesFor()`.

## Kept as it was written

- **The trigger** `activity_event_kept` (migration 0132) refuses every update and delete. A delete passes only when the transaction has set `activity.retention` **and** the row is past the law's floor. `activity_digest_kept` does the same for the seals. `one-way-doors.test.ts` allows the word in `activityLog.ts` alone.
- **In a check script,** clear up with `SET session_replication_role = replica` on your own connection, then `DEFAULT`, and refuse a database that isn't on this machine, as `activity-check.mjs` does (`unguarded()`): staging's own user may be able to do it too. Leaving the rows is fine.
- **A new trigger on the table** needs `GRANT TRIGGER ON "activity_event" TO postgres` first: 0132 took that right from its owner. It would pass in CI, whose owner is a superuser, and fail on Supabase.
- **The night's work** is `lookAfterLog()`, queue `activity.log`, 02:40: `digestDays()` seals each day that has been over for an hour, `checkDigests()` checks the last 31 days and 200 older parts of days, and that days already cleared are still empty, `clearOldEvents()` takes out what is past its time, a class of a day at a time, in the transaction that has just checked it.
- **The hash** is over each row as sorted JSON without its empty columns. **A column of `activity_event` may only be added, and empty.** One filled, retyped or dropped breaks every seal, and there is no way to seal again, on purpose: whoever could would be able to hide a change. So `audit_id` stays when the old table goes.
- **Alerts:** `raiseActivityAlert()` keeps one by its key; `tellActivityAlerts()` sends it, through the outbox.

## Who looked

`LOOKS` in `layers/activity/server/utils/looks.ts` lists the addresses, and `traceLook()` writes the event after a 200 has gone. **A new staff route that shows a guest's phone or email, or sends a file, gets a line there** (the test finds the second kind by itself). A route that knows more than its address says (whose chat, how many numbers) writes its own event and says so in the test's `OWN`.

## System → Activity

`GET /api/admin/activity`, its file `POST …/export`, and `PlatformActivity.vue`.

- **Its reader is its own:** `platformFeed()` has no `mayRead()`, so only a route that has checked for a sys-admin may call it (a test lists them). Never widen the tenants' reader instead.
- **A story** is `storyKey()` (what was pasted) and `story()` (what it pulls). Each key is looked up by its own index (`anyOf()`), never in one long `or`. A payment also brings what its own request or notice did, for its booking or for none, and of a job run only its booking's, so a sweep that touched fifty bookings brings one.
- **Words** go beside an event with `trace({ words })`, both or neither. `forgetWords()` takes a booking's when its guest is forgotten; words about no booking stay until their event goes, so ask staff to leave names out.
- **`request_id` is at the end of each line of the server's log,** so a line in Railway and a story here find each other.
- **Jumps:** `lookForJumps()`, queue `activity.jumps`, at 17 minutes past each hour: today and yesterday, each against the average of the 28 days before it, in `WHAT` by what counts as one. The key `kind:day` keeps it from being told twice. A new kind goes there, in `ACTIVITY_ALERT_RULES`, in `JUMPS` (its words) and in the table's check.
- **AI agents' reads** are `agent_call_day`, a number a day for each way in and assistant, counted in the plugin that wraps every request. The monthly counts in System → AI and agents (D113) are as they were.

## One event, one partner

An event names one supplier. When something concerns several, each gets a row of its own: `CONCERNS` in `trace.ts` lists the booking's actions that are news to every partner on it, and what each partner's row is called. The host's view drops those rows, because the booking's own line says it (`SAID_BY`).

## Not for deciding

The site never searches the log to decide something: that is state, and has a column or a row of its own (`booking.messages_sent`, `invoice.last_send_result`, `activity_alert`). WhatsApp's notices are the one reader: they look for what happened in the last two hours, and `message_log` says what was sent.

## Checks

A check script written before #1037 reads `audit_log`: `readTheLog(db)` (`scripts/lib/the-log.mjs`) makes that name a view of the events and their words on its own connection. A new check asks `activity_event`.


`tests/unit/activity/`; `scripts/activity-check.mjs` (a booking booked, paid, answered, messaged, cancelled and forgotten, with every row read for personal data; the log refusing every insert while a booking is made); `scripts/rls-cross-tenant.mjs` (each organisation reads its own rows and columns, and writes none); `scripts/api-cross-tenant.mjs` (another organisation's activity, as a page and a file).

## Still to come (#989)

