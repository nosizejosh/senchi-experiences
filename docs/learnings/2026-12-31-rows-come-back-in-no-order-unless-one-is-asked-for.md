## 2026-12-31 — Rows come back in no order unless one is asked for (#1310)

| What happened | Why | Now |
|---|---|---|
| The `people` smoke group failed once on a refund shared by two payers: "half of it refused says so" (409, 0). The same code had passed the night before | The payments were read with no order, and `splitRefund()` took the payers as they came. Postgres gives rows as it keeps them, and a changed row can be kept again after the others. So whose refund was asked for first, and who got an odd pesewa, could differ from one read to the next | `splitRefund()` puts them in order itself, by when they paid and then by id, so every sum it shares out has it, and a cancellation reads its payments in that order too. The unit test tries every order; in `incident-check.mjs` the one who paid first is the row written second. A sum that rounds, or stops part way, sorts what it is given |
