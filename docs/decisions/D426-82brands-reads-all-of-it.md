## 2026-12-27 — D426: 82Brands reads the whole event log, pulls a story by any of its keys, and is told when something jumps

- **Decision (#1036, epic #989, slice 4; Josh's answers of 27 December):**
  - **System → Activity** has every event at both levels, with every filter, fifty lines at a time. The same is at `GET /api/admin/activity` for support tools. Sys-admins only.
  - **Pull a story** by what people have: a booking code (even in a sentence), a payment's reference, Paystack's own number for a transaction or a refund, or the id of a request, a job run, a notice or a line. A payment brings what its own request or notice did too, for its booking or for none, and of a job run only its booking's. A booking brings its payments' lines. Words look in names and actions.
  - **People by name.** This is 82Brands' own view, so staff and partners' people are shown as they are. A guest never is: no event knows who one was.
  - **Its reader is separate** from hosts' and partners', so what they may read is never loosened for it.
  - **The file is for sys-admins with two-step sign-in, who say why** (Josh). No file is given unless the line that says so is kept.
  - **Words staff type are kept beside an event, never in it:** a new table, `activity_words`, which can be changed: a booking's words go when its guest is forgotten, and any go with their event. Words about no booking stay, so the download's box asks staff to leave guests' names out. The download's reason is the first; the reasons in the old audit log follow in slice 5.
  - **Told when something jumps:** refunds asked for, downloads, failed sign-ins and guests forgotten on request. Every hour, today and yesterday are each compared with the average of the 28 days before (or of as many as the log has): a jump is 3 times that, and at least 5, 20, 20 and 5. All five numbers are settings. Told once for each day, by email and to the team's phones, through the outbox.
  - **AI agents' public reads are a number a day** (Josh), not events: the way in and the assistant's name, nothing about who or what.
  - **The request's id is printed on its line in the server's log,** so Railway's log and the story find each other.
- **Why:** support had three places to look (the audit log, Paystack's notices, Railway's log) and nothing joined them.
- **Found on the way (#1161):** Checkout opened lost its payment's reference, because it is written before the payment is committed. A reference made of the event's own booking code is ours by its shape, and is kept.
- **Replaces:** nothing yet. System → Audit log stays until slice 5.
- **Migration 0133** adds `activity_words`, and two columns slice 5 needs so its callers can stop reading the audit log (`booking.messages_sent`, `invoice.last_send_result`).
