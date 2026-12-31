## 2026-12-27 — A setting read while it was being saved (#1005)

| What happened | Why | Fix | Check |
|---|---|---|---|
| For 15 seconds after a save the old setting could still be used, and a guest page made then kept it for 5 minutes | A read that began before the save finished after it, and put the old value back in the copy the save had just dropped. #906 had fixed the same thing for the pages, and six settings each kept a copy of their own | One store for settings, `settingStore()`: a save raises a count, and what a read brings back under an older one isn't kept. The concierge's is still its own (#1135) | `setting-store.test.ts` holds a read open across a save, and fails a file that reads `platform_setting` and keeps it any other way. It doesn't see a copy of what `rulesNow()` or `rulesEras()` gave: `retentionPeriods.ts` keeps one for 15 seconds, which no guest page is made from |
