## 2026-12-30 — D473: Too few quotes out: once a week, the next leads to write to, from the pipeline

- **Decision (#1096, R15):** when company quotes out are under their part of the month so far (three times the month's company-day target, both the rulebook's), the desk leaves one task a week in System → AI desks: the next companies and institutions nobody has written to, the most valuable first, five by default.
  - **It finds no new names.** Nothing it has reads the web (D471). When fewer than a batch are left, the task says how many more to look for.
  - **Judged as the control room judges it**, by the same code (`controlLines('R15')`), on quotes counted as it looks. So the task and the red tile never disagree about the limit.
  - **Once a week whatever became of the task,** by a row of its own (`sales_batch`). Marking it done doesn't bring it back the next hour.
  - **Nothing until somebody sets the target.** Company days wanted a month has no value yet (D430), and a limit nobody chose is never read as 0.
- **Still open:** R15 counts quotes to Companies only, and a lead becomes one when it is won, so the count can miss quotes to leads (#1275).
- **Why:** on the 1st of a month every count is under its target. A task that repeats each hour, or starts red each month, is soon ignored.
- **Builds on:** D430, D431, D446, D439.
