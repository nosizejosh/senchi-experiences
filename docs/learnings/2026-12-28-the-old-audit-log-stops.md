## 2026-12-28 — The old audit log stops (#1037)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A record of what happened was also what the site decided by: the gap between two messages, whether an invoice went, who had been told of a gift card alert | The audit log was the only place that said so, and code read it back | Each has a column or a row of its own (`booking.messages_sent`, `invoice.last_send_result`, `activity_alert`). The log is read by people and never decides anything | `message-check.mjs`, `corporate-check.mjs`, `gift-card-check.mjs` |
| A check passed after the change because it had stopped looking: it searched the old table for a phone number, and the old table was empty | "Nothing found" is also what an empty table says | A check that finds nothing first shows there is something to look through | `whatsapp-check.mjs`; found by the fresh review |
