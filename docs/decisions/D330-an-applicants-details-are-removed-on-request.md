## 2026-12-24 — D330: an applicant 82Brands didn't take on is removed when it asks, from System → Organisations

- **Decision (#729):** **Remove their details**, on an application that isn't waiting for an answer, deletes for good:
  - the application;
  - its files, archived ones too, with their stored copies (D190's archive-first step doesn't apply: the business they belong to is going);
  - the business, its members and invitations;
  - each account that belongs to nothing else, with its sign-ins, photo and questions to Ask Help. One in another business, a tester's, an administrator's, or one named on any other record (work it did for a host) stays, and the page says why.
- **"Withdrawn" is not a status.** Someone who changes their mind asks us. A draft, one sent back and a declined one can be removed at once. One waiting for an answer is declined first, so a removal never races a decision.
- **Hard blocks (D88), in the server:**
  - A sys-admin with two-step sign-in, who types the business's web address.
  - Never 82Brands, a host, a partner or an approved application (409).
  - Never a business or an account that anything else points at. The server reads the database's own foreign keys to organisations and to people, and stops if any table but the applicant's own has a row. So a booking, payment, product or payout stops it, no guest record changes, and a table added later is covered if it has the foreign key.
  - One transaction, the accounts and the audit row included, so nothing is removed without its row. The stored files go first: if one can't be deleted nothing else is, the audit log says how many went, and asking again finishes it.
- **What stays:** the audit row that it was done, by whom, and how many files and accounts. The earlier audit rows stay too, by id: where the person signed in from is cleared, and their email with it.
- **The audit log no longer keeps emails.** Sign-ups and failed sign-ins wrote the address typed (against rule 7 of the security baseline). They now keep a keyed tag, so repeats still match. An applicant's file rows carry its id, not its web address.
- **Not reached:** the emails about it in our own mailbox (the manual says to delete them by hand), and the server's log, which has the business's web address until Railway drops it.
- **Not automatic:** nothing is removed because time has passed. That is a retention rule, for when the lawyer's advice is in (#107).
- **Why:** the privacy notice says we remove an applicant's details if they ask (D291), and until now that was a change by hand in the database. It is needed before `NUXT_TENANT_SIGNUP_ENABLED` goes on in production.
