## 2026-12-27 — Ready, and red on the type check (#1086)

| What happened | Why | Fix | Check |
|---|---|---|---|
| #1138 passed `ready.mjs`, was marked ready and failed CI on 292 type errors. The next day a merge from `develop` with no clash left it importing a function that had moved, and the whole unit suite passed | `ready.mjs` ran the suite, lint, the docs guard and the trial merges, not `type-slips.mjs` | The two types put right, the import moved | `ready.mjs` runs `nuxt prepare` and `type-slips.mjs`, and names the errors in the files the branch changed (#1179, `ready.test.ts`) |
