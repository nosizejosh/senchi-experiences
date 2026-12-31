## 2026-12-24 — Paying hosts and removing applicants (#729 to #731)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Switching a host on for the payout list would have paid again everything already paid by hand; so would cancelling an old trip later (#730, found by the fresh review) | The list looked at what was owed, not at when it began to be the way the host is paid | Only stops over from the day it was switched on count, read from the setting's history | `scripts/host-payout-check.mjs`; the fresh review's "money and deletes" lines |
| A failed payout that a subscription took whole could never be paid or closed (#731, found by the fresh review) | Only an owed payout takes new stops; a failed one was still charged | A failed payout keeps what it took when it was sent | `scripts/host-payout-check.mjs` |
| Every sign-up and failed sign-in kept the email address typed in the audit log, against the security baseline (#729, found by the fresh review) | The rule was written, and nothing looked at the table | A keyed tag in place of the address | The smoke test's "No email addresses in the audit log", in every group |
| Migration 0109 would have been skipped on Supabase without an error, had it merged after 0107 (#730, seen in #800) | Drizzle goes by the journal's `when`, and reserved numbers are generated in any order | Its `when` moved after theirs, by hand | Nothing yet: #800 |
