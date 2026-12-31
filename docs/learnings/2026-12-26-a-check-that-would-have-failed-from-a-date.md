## 2026-12-26 — A check that would have failed from a date (#914)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A new smoke check would have failed on every pull request from 8 Feb 2027, three weeks before launch | It used a test lodge from the seeds, which stop adding test products on their `stockUntil`, and CI seeds an empty database each time | It uses a partner that stays, with products of its own that it removes | The fresh review; the older checks that name test products are #1014 |
| Two suppliers of one change would have shared one record and one email key, so the second would never have been told | Messages and what was told were kept by role, and a role had only ever had one supplier | `supplierKey()` gives each its own, and the first keeps the old one | `weather-shares-check.mjs` reads both keys (#914) |
