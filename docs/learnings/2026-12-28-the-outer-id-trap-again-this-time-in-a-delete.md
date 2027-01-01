## 2026-12-28 — The outer id trap again, this time in a delete (#1139)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The nightly job deleted a business a scout had visited that day (found before opening the pull request) | The same as #45: `${fieldProspect.id}` inside a subquery in Drizzle's `sql`. In a query that reads one table Drizzle prints a bare `"id"`, which was the visit's own, so no visit was ever found. The same words in System → Scouts, a query with joins, were right, so the page said one thing and the job did another | The tables are spelled out: `field_prospect.id` | `scout-check.mjs` runs the job on an old business with a visit since, and on one with a photo since. A job that deletes is tried on what it must keep, not only on what it must delete |
