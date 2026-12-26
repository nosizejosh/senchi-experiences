## 2026-12-26 — D402: One event for everything that happens, written once by trace(), with no personal data possible in it

- **Decision (Josh, 26 December, epic #989; slice 1, #990):** a new table, `activity_event`, holds one row for each thing that happens. It is read at two levels: `tenant` (the host or partner may see it) and `platform` (82Brands sees everything). `trace()` is the only thing that writes it.
  - **A new table beside `audit_log`, not new columns on it.** The old table has an IP address, a device and free text on every row, code clears some of them when an applicant is removed (D330), and six places read it to decide something (whether a message went two minutes ago, whether an alert was sent). None of that can become append-only or be shown to a partner. Until slice 5 moves the callers, `logAuditEvent()` writes both, joined by `audit_id`.
  - **No personal data, by construction.** An event takes values from a closed vocabulary: amounts, counts, days, ids, codes, and the words our own code uses. A name, number, email, address or typed sentence isn't refused with an error; it is left out, whoever calls. There is no column to put one in. Reasons staff type stay where they were (the audit row, the setting's history).
  - **Whose it is, is looked up, not passed in.** `trace()` reads the host and partner from the row the event is about. If it can't tell, only 82Brands sees it.
  - **A partner is named only on what it may see**, and such a row holds no money but the partner's own payout.
  - **What it belongs to is carried.** Each request and each job's run has an id that every event in it shares, with Paystack's notice when there is one.
  - **Writing an event never stops the work.** Outside a transaction a failure is one line in the log. Given a transaction, the event is kept or lost with the change.
- **What a booking's history shows:** its events, newest first by day (the canvas's "Activity" row), with staff's typed reason read from the audit row beside each. It now has receipts, reminders, payments received and refunds asked for, which it missed (#995). A partner's person shows as the partner, 82Brands' staff as 82Brands, and the guest as "the guest".
- **No foreign keys on the table.** An event outlives what it is about, and a key to an organisation would stop an applicant's removal, which refuses when any table points at the business (D330).
- **Why:** nothing joined the audit log, Paystack's notices and the message log into what happened to one booking, and the audit log couldn't be shown to a tenant or kept whole when a guest is forgotten.
- **Replaces:** nothing yet. `docs/code/04-audit-logging.md` is retired in slice 5.
- **Not in this slice:** append-only by the database, the daily digest, how long events are kept and who looked (slice 3). Until then a unit test fails any code that changes or deletes an event.
- **Migration 0126** adds the table, row-level security on, no policy.
