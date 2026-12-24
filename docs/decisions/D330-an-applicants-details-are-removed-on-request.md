## 2026-12-24 — D330: an applicant 82Brands didn't take on is removed when it asks, from System → Organisations

- **Decision (#729):** **Remove their details**, on an application that isn't waiting for an answer, deletes for good:
  - the application;
  - its files, archived ones too, with their stored copies (D190's archive-first step doesn't apply: the business they belong to is going);
  - the business, its members and invitations;
  - each account that belongs to no other business, the way System → Users deletes one (D213). An account that is in another business, a tester's or an administrator's stays, and the page says so.
- **"Withdrawn" is not a status.** Someone who changes their mind asks us. A draft, one sent back and a declined one can be removed at once. One waiting for an answer is declined first, so a removal never races a decision.
- **Hard blocks (D88), in the server:**
  - A sys-admin with two-step sign-in, who types the business's web address.
  - Never 82Brands, a host, a partner or an approved application (409).
  - Never a business that anything else points at. The server asks the database for every table that refers to organisations and refuses if any but the five above has a row. So a booking, payment, product or payout stops it, and a table added later is covered without a change here. No guest record is touched.
  - One transaction, locked on the business. The stored files go first: if one can't be deleted nothing else is, and asking again finishes it.
- **What stays:** the audit row that it was done, who did it and how many files and people, by id. The business's earlier audit rows stay too, and none holds a name, number or address: from now on an applicant's file rows carry its id, not its web address.
- **By hand:** the emails about it in our own mailbox. The manual says so.
- **Not automatic:** nothing is removed because time has passed. That is a retention rule, for when the lawyer's advice is in (#107).
- **Why:** the privacy notice says we remove an applicant's details if they ask (D291), and until now that was a change by hand in the database. It is needed before `NUXT_TENANT_SIGNUP_ENABLED` goes on in production.
