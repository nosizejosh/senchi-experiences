## 2027-01-01 — The concierge's cap, read while it was being saved (#1135)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A cap lowered to stop the concierge could leave it answering guests for 15 seconds, and on offer for 30 | #1005 again, in the one file it left out. That issue named the settings; `conciergeOn()` kept an answer worked out from them in a variable of its own, twice as long | Both are kept in `settingStore()`, which doesn't keep what a read brings back from before a save. When a setting's copy is fixed, look for what is worked out from it and kept too | `settings-race.test.ts` saves while a read is held open, for the settings and for the answer. `setting-store.test.ts` now finds no file that reads the table and keeps a copy of its own, and shows its search still would. It doesn't see a copy of what another function gave (`retentionPeriods.ts`, #1465) |
