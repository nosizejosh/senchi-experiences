## 2026-12-27 — D425: The event log is kept as it was written, for as long as the law asks, and says who looked

- **Decision (#1035, epic #989, slice 3; Josh's answers of 27 December):**
  - **Nothing changes an event.** The app connects as the table's owner, who could give any grant back to itself, so a trigger refuses every change and delete as well as the grants. When it was written (`written_at`) is the database's clock, never the caller's.
  - **One job may clear, and only what is old enough.** It says so in its own transaction, and the trigger still holds the law's floor: money 6 years, who looked 12 months, the rest 24. A wrong setting, or code that says the same word, can't delete sooner.
  - **How long:** money **7 years** and never under 6, who looked **12 months**, the rest **24 months**: settings in System → Activity, whose lowest values are those floors. Forward only, both ways, as guests' data (D282): a line keeps the period it was written under. `kind` decides (money, access, all others), so an action that says an amount is under Money or on a short list of those that only say a price; a test holds the list.
  - **Each day is sealed.** The night after, a row keeps how many events there were of each class and a hash over them. The last 31 days are checked every night and older ones in turn. A day that no longer fits is never cleared, shows in System → Activity, and is emailed once. Each seal is also in Railway's log, outside the database.
  - **Who looked is an event:** a booking's page, the Guests page, a pick-up's phone number, a file, a guest looked up, and every download (statements, invoices, monthly totals). The host reads it for its own guests. The same person at the same thing within an hour (a setting) is one look; a download always counts. Seeing only a name in a list isn't a look.
  - **They are listed by address in one place** (`looks.ts`), written after the answer has gone, so no page is slower and no route can forget. A test fails a new staff route that sends a file and isn't there.
  - **A guest's copy given out, or a guest forgotten,** is also said on each of their bookings, so its host knows.
- **What it can't do:** someone with the database's own password can switch a trigger off. That is what the seals, and their copy in Railway's log, are for.
- **Money's six years** come from the Revenue Administration Act 2016 (Act 915). The date they count from is for the accountant to confirm; seven years covers it until then.
- **No trigger for emptying the whole table at once:** the migration guard refuses that word, so the owner's right to do it is simply not given back. In CI and locally the owner is a superuser and grants don't bind it; on Supabase it isn't.
- **Also in the migration,** for slice 4 (#1036): the alerts table's other kinds, daily counts of AI agents' calls, and indexes for a job's run and a Paystack notice.
- **Why:** a log that can be edited proves nothing, one kept for ever holds more about staff than it needs, and nobody could say who had opened a guest's details.
- **Replaces:** D402's and D403's "until slice 3". The seven, one and two years D403 recorded are now settings.
- **Migration 0132** adds four things: `written_at`, `activity_digest`, `activity_alert` and `agent_call_day`, with the triggers and grants.
