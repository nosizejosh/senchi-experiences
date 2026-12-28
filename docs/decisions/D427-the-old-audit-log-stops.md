## 2026-12-28 — D427: the event log is the only one: the old audit log stops, and what was read from it to decide things has a home of its own

- **Decision (#1037, epic #989, slice 5):**
  - **Every caller writes with `trace()`,** about 235 of them, and `logAuditEvent()` is gone. Nothing writes `audit_log`. Its rows stay, readable in System → Audit log, which says when it stopped. A booking's history still shows its old lines.
  - **Words go beside the event by themselves.** A reason, an error, a stop's or a company's name given as a fact is a fact when it is one of our own words; otherwise `trace()` keeps it in `activity_words`, with any email address and phone number masked. Nobody has to remember to. 82Brands reads them in System → Activity and a host in its booking's history; the file leaves out what was typed on a booking or a gift card, since that can name a guest. Forgetting a guest takes these words away, and what was typed on their bookings in the old log too.
  - **The action alone says the filter.** The starter's `category` is gone. All 204 actions named in the code are under the filter they were.
  - **What the site decides by is not a log.** The two-minute gap between messages is `booking.messages_sent`; what an invoice's last email did is `invoice.last_send_result`; the day's gift card sales alert is a row of `activity_alert`, one a day by its key, so two sales at the same moment can't send it twice. WhatsApp's notices look for what just happened in the event log.
  - **Records that must stand or fall with the work** (a guest forgotten, an applicant or an account removed, a month written off) are events in the same transaction.
- **What hosts and partners expected and didn't get (#1034):**
  - **A booking cancelled or moved is news to each partner with a stop on it,** so each has a line of its own (`partner.booking_off`, `partner.booking_moved`), written with the booking's by `trace()`, whoever cancels or moves it. It says the days and nothing else: never why, never an amount, never which other partner said no. Not for a partner that said no or didn't answer, one whose stop was swapped away or taken off a quote, or a booking no partner had heard of yet. A host reads the booking's own line once.
  - **An experience a partner took back** is a line for both.
  - **What a guest in a flat ordered from a partner** (told, moved, off) is the partner's to read too.
  - **A flat's card made again** names the flat, and an affiliate is kept by its id. Affiliates stay with 82Brands: they belong to no host.
- **What is no longer kept:**
  - **IP addresses and devices** on sign-ins, uploads and removals. Signed-in sessions keep theirs until they end.
  - **The keyed tag of an address** someone tried to sign in with. A failed sign-in says only that it was someone not signed in.
  - **What another table already has:** a rate card's prices, an offer's code and where a guest came from (the booking), a bank transfer's reference (the transfer), the names of the fields that forgetting a guest clears (`FORGOTTEN_FIELDS`).
- **Why:** two logs disagreed about what they kept, one held free text and addresses for good, and the site made decisions by searching it.
- **Replaces:** the starter's audit log (`docs/code/04-audit-logging.md`, removed), and in D402 the line that the reasons staff type are read from the row beside each event.
- **No migration.** Its columns came with 0133 (D426). The old table is not dropped, and `activity_event.audit_id` stays: the seals are over it.
