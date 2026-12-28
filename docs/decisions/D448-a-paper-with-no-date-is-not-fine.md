## 2026-12-28 — D448: Dated papers are kept with the risks, one with no date is never fine, and R38 opens a task

- **Decision (#1125, D431, D446):** licences, registrations, cover and filings are rows with the day they lapse, an owner, a note and, where it is regular, how many months until the next.
  - **No date means it may have lapsed already.** It says **It needs a date**, comes first in the list, and keeps R38 from **Inside**. The tourism licence, the data protection registration, the insurance and the tax filings were asked of Josh on 28 December 2026 and not known, so they load that way. Nobody's guess is in the app.
  - **Due from R38's days before** (30), the day itself and every day after, until it has a later date or is closed.
- **R38's measure** is read each hour, and at once after any change: days since each open risk was reviewed, and until each paper lapses. It isn't worked out again for past days, since what it reads has moved on. The rule is crossed on the same days a task opens: a review on the 36th day, a paper from the 30th day before.
- **A task** opens each morning, and at once when a date typed is already due. One waits for each risk or paper at a time. A review, a renewal or a close ends it, with who did it. R38's tile leads to them.
- **Left for the issues that build it:** nobody is messaged. The owner sees the task in the control room until the playbooks tell people (#1089) and the approvals inbox has its notices (#1090).
- **R36** was already in the registry (#1086) and measured (#1087). It is the warning of the front-door risk.
- **Migration 0147** adds `risk`, `risk_obligation`, `risk_change` and `risk_task`: each with `organization_id`, row-level security on and no policy, since they are 82Brands' own. It runs after 0141.
- **Why:** a licence that lapses stops sales the same day, and an empty date that looks fine is how that happens.
- **Replaces:** nothing.
