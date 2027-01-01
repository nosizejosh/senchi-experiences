## 2027-01-01 — An invitation id that was no id answered 500, and its issue closed itself (#1391)

| What happened | Why | Now |
|---|---|---|
| `GET /api/org/invitations/not-a-uuid`, and cancel, accept and decline on the same address, answered 500 | The id in the address went straight into a query on a `uuid` column, and Postgres refuses the text. The smoke test only ever asked with real ids | `invitationIdOf()` answers the missing invitation's 404; "Security checks (D27)" tries all four |
| The issue was closed as done with the bug still there | Another pull request's description said it had seen this one and not "fixed: #n". GitHub reads the keyword and the number, not the "not" in front | In a description, name an unfixed issue with no closing word before its number: "Seen, still open: #n" |
