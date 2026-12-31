## 2026-12-27 — What a review can miss and a scan can't (#1047, #1061, #1074)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A check's files with signed links to its own bookings were in the repository | `.gitignore` names them, but a file added once is kept | Taken out | `ignored-files.test.ts` |
| A test said to tap **Send their booking**; the button is **Email their booking** | Nothing compared the plans with the app | The plan's words | `button-names.test.ts`: 776 names, 7 known exceptions |
| Stopping the smoke server by its path stopped the shell that ran the step | `pkill -f` matches the shell's own command line | By its process number, in `server.pid` | `smoke-groups.test.ts` |
| Sign-in's own routes and the in-stay money routes opened no one-way door, so no label and no review (#1177) | The guard's list of files was written by hand and these were never on it | Added | `pr-guard.test.ts` |
| Fourteen smoke steps were named only up to the first " #" (#1149) | Unquoted in YAML, the rest is a comment | Quoted | `smoke-groups.test.ts` |
| `guest-data-check` failed when run twice within ten minutes (#1238) | It read rows back by their age, so it read the last run's too | From the time the run started | `check-scripts.test.ts` |
| A check failed with nothing wrong in 3 to 7% of runs (#1047) | A few digits looked for in a whole answer, which holds ids | The whole number | `check-scripts.test.ts` |
| CI failed after "ready" on the public API's path count (#1238) | A number typed in `smoke.yml`, checked nowhere locally | None needed | `api-v1.test.ts` compares it with `V1_PATHS` |
