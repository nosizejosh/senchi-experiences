## 2026-12-30 — A check script killed before its end leaves the admin on two-step sign-in (#1113)

| What happened | Why | Now |
|---|---|---|
| After one check was cut off by a time limit, the next nine all failed with 401 on sign-in | Checks that change settings turn two-step sign-in on for the admin and put it back at the end. A killed one never gets there | Give a check time to finish: `trip-days-check.mjs` takes about five minutes. If one was killed, drop the database and seed it again before the next, and read nothing into the failures in between |
