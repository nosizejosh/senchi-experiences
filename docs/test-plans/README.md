# Test plans as CSV (D64)

Each Senchi test plan is a Claude Doc ("Senchi test plan: <area>") that Josh reads, and a CSV here that the Test Lab loads. One CSV per plan, the same for every tester: a round gives each tester different **sections** of it, not a different file.

- **Format:** `section,number,title,minutes,access`, one line per test, as in `manual/12-test-lab.md`. The title is a short name; the steps and the expected result stay in the Claude Doc.
- **The full plan in the repository too:** from `files-and-trust.md` on (Josh, 16 Dec 2026), a plan's steps and expected results are also kept here as `<area>.md`, so the tests never live only in a Claude Doc. The Claude Doc is the copy for reading; where they differ, the repository is right.
- **Who writes it:** the pull request that adds or changes a plan's tests updates its CSV here in the same pull request (CLAUDE.md rule 12), with section letters and test numbers matching the doc and never reused.
- **Picking a section letter:** read the plan doc's headings first, not only this CSV. Another chat's open pull request may already have written its section into the doc (#415: section N of the booking plan was the SMS receipts' before its CSV lines were merged, so #384 took O).
- **Loading:** after merging, a sys-admin opens System → Test Lab → Test plans, presses **Load again** beside the plan (or types its name the first time), pastes the whole file and loads it. Tests no longer listed are retired, not deleted.
- **Minutes:** the time a careful tester needs, including setting up; pay counts at most 1.5 times this (D64).
- **Access:** `guest` (the public site), `backoffice` (a test account in a test host organisation, or the tester's own /lab), `sysadmin` (stays with Josh; never assigned to testers).

| File | Plan |
| --- | --- |
| `test-lab.csv` | [Senchi test plan: Test Lab](https://claude.ai/artifact/LkFJeihTZfY27cEav3zPDB) |
| `guest-booking.csv` | [Senchi test plan: guest booking](https://claude.ai/artifact/8u27MXdtmsRn3THDupqN4d) |
| `booking-payment.csv` | [Senchi test plan: booking and payment](https://claude.ai/artifact/SBa8uQCeyreyMpAawW3ZGU) |
| `help-whats-new.csv` | [Senchi test plan: Help and What's new](https://claude.ai/artifact/8HUhUgTsDW3aQ8kr497dCS) |
| `motion-media.csv` | [Senchi test plan: motion and media](https://claude.ai/artifact/KZvEKmmsG6Kxe1zcmfePbV) |
| `search-structured-data.csv` | [Senchi test plan: search and structured data](https://claude.ai/artifact/Gx4RLr5NVoXK6YTAT1dsR7) |
| `back-office.csv` | [Senchi test plan: back office](https://claude.ai/artifact/5Qq3vYXEiLxAtA4emxHtTV) |
| `payouts.csv` | [Senchi test plan: payouts](https://claude.ai/artifact/C7tJF67dxgG1QGfqrFBptQ) |
| `reports-guest-data.csv` | [Senchi test plan: reports and guest data](https://claude.ai/artifact/KZJijgZREiE4smhScYiRzj) |
| `theme-editing.csv` | [Senchi test plan: theme editing](https://claude.ai/artifact/PBQTNxDtktfaot6KRUbXbx) |
| `ai-agents.csv` | [Senchi test plan: AI agents](https://claude.ai/artifact/1gNPvUd8bZ8Hwp76aJ6CZt) |
| `files-and-trust.csv` | [Senchi test plan: files and trust](https://claude.ai/artifact/BE2WQBR9iRARP5SuE4DvQe); full steps and expected results in `files-and-trust.md` |

The planner and two-step sign-in plans get their files when their first round is assigned (#282).
