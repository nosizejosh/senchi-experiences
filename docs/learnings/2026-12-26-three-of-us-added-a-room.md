## 2026-12-26 — "Three of us" added a room (#957, #993)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| "Three kids" in the planner's chat put the Family room for three on the day | Words are matched to a stop's name by any word of four letters or more, and "three" and "four" are in the names of rooms | Number words never name a stop | Reading the chat on the production build; now `plan-change.test.ts` |
