## 2026-12-27 — D461: A split payer's balance reminder is kept by the date it is about, and its two days are settings

- **Decision (#1000):** the two reminders of the rest of a share go once for each balance date, not once for the booking. When a booking moves and its balance date with it, whoever still owes is reminded for the new date too, as a push reminder already was (D149). Moved back to a date they were reminded about, nothing goes twice.
  - **How it is kept:** the round names the date, `balance7:2027-01-08`, in `payer_reminder` and in `message_log`. The unique key stays as it was, so the code running before this keeps working while the new one starts.
  - **Rows from before** have no date. The first reminder counts for a balance date up to a week after it went, the last for one up to a day after, as they were sent, and for no other; so nobody is reminded twice as this goes live. One that a channel refused is tried again there only, under the name it has. An old first reminder can still stand for a new date within its week: that payer gets the last one, not the first.
  - **Going back to the release before this** would remind people again: that code doesn't know the names with a date.
  - **A refused one** is tried again only for the date the balance is due now.
  - **When they go is a setting (D267),** System → Reminders: 7 days before (3 to 14) and 1 day before (1 or 2), as they were.
- **Why:** staff move a booking, its balance date moves, and a payer who had the reminder for the old day was never told the new one.
- **Replaces:** in D274, "Not here: the balance reminders a week and a day before (D192) stay as built"; in D218, "each round goes once per payer and channel" for these two; in D393, "A payer who already had the week-before reminder for the old balance date doesn't get it again for the new one (#1000)".
- **Migration 0153** widens the check on `payer_reminder.round`. It is dropped and put back wider in one transaction, and every row passes it. The migration guard counts any dropped constraint (D173), so Josh labels the pull request, as for 0118 and 0125.
