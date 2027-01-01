## 2027-01-01 — A clear-out nobody ran failed every day for a week (#1392)

| What happened | Why | Now |
|---|---|---|
| WhatsApp chats and Meta's notices were never deleted: the daily job ended `failed: Invalid time value` every time since #664 | #664 moved the concierge's `keepDays` into a setting; WhatsApp's clear-out still read the old field, got `undefined`, and counted an invalid date. The type check knew, but its message was one among the tolerated type errors. No check ran the job, and a failed job tells nobody | A fixed `CHAT_KEEP_DAYS`, the notice's 30 days. `whatsapp-check` sends the job with an old chat and a new one, and asks that it completes. A unit test holds the number to the notice's words |

Every job that deletes needs a check that runs it and asks how it ended, not only what it should have removed.
