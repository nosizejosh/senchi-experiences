## 2027-01-01 — The concierge's cap, read while it was being saved (#1135)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A cap lowered to stop the concierge could leave it answering guests: the old settings for 15 seconds, and "it is on" for 30 | #1005 again, in the one file it left out. That issue named the settings; `conciergeOn()` kept an answer worked out from them in a variable of its own, twice as long | Both are kept in `settingStore()`, which doesn't keep what a read brings back from before a save. When a setting's copy is fixed, look for what is worked out from it and kept too | `settings-race.test.ts` saves while a read is held open, for the settings and for the answer. `setting-store.test.ts` now lets no file keep a setting any other way, and shows its search still finds one that does |
