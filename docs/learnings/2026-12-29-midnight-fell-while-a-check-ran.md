## 2026-12-29 — Midnight fell while a check ran (#1051, #1053)

| What happened | Why | Fix | Check |
|---|---|---|---|
| `in-stay-check.mjs` and `whatsapp-check.mjs` failed when midnight (UTC, which is Accra's clock) fell during or just before their run | Each settled "today", or a time some hours ahead, at its start, and the server answered for the day it was by then. WhatsApp's check also took a date from one moment and a time of day from another, which don't match once the gap to midnight is shorter than the offset | A check that needs one day throughout waits for the new day when little of this one is left (`sameDayFor()`, `scripts/lib/new-day.mjs`); a date and its time come from one moment | Run a check with the clock of the server, the database and the script pinned just before midnight (libfaketime). A new check that builds today's date does the same |

A check that waits for a message sent at an hour of the day sets that hour itself (#1387): `gate-check.mjs` wrote its hours under `rules.messages`, which nothing reads, so it failed from midnight to 08:00. Its stop is now set an hour or so ahead, as `trip-days-check.mjs` does.
