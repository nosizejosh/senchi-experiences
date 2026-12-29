## 2026-12-29 — D465: A job wakes its worker; the worker asks every 25 seconds, and every 10 where a guest waits

- **Decision (#1241):**
  - **A job being queued wakes its worker** (pg-boss's `notify`, PostgreSQL's LISTEN/NOTIFY), on every queue. The session pooler we use (port 5432) carries it; transaction mode (6543) doesn't. Queues made earlier are switched on when the server starts.
  - **Asking is the safety net**, for a wake-up that never came: every queue is asked every **25 seconds**, and the four a guest waits on every **10**: `payments.event`, `payments.verify`, `whatsapp.event` and `whatsapp.chat`. A queue whose own schedule is hourly or less often is asked every **5 minutes**. If the server never got to listen, those four are asked every 2 seconds, as before; a listener lost later comes back by itself within about 30 seconds.
  - **After a job the worker asks again at once,** so ten receipts queued together go one after another, not one every 25 seconds.
  - **One place sets it:** `paceJobs()` wraps `work()` in `server/plugins/pgboss.ts` (`server/utils/jobPace.ts`), so a new job needs nothing and can't go back to pg-boss's own 2 seconds. A layer that sets its own pace fails `job-pace.test.ts`.
  - **The two numbers are environment settings with defaults** (`NUXT_JOBS_POLL_SECONDS`, `NUXT_JOBS_GUEST_POLL_SECONDS`), not business rules in System: they are how the machine runs, and no guest or host would choose them (D267). The first is held at 25 or under: pg-boss reads the schedule every 30 seconds, and the two together stay under a minute even with no wake-ups at all.
  - **pg-boss's own housekeeping every 5 minutes**, not every minute, and its copy of the queue list every hour. A job whose server stopped in the middle is given back up to 4 minutes later than before, on top of the 15 it already waited.
  - **Connections stay open 90 seconds** when idle, longer than the minute between jobs: opening one again costs about 4 KB. pg-boss's pool is 1, not 2, beside the one that listens, so the server still holds at most 7 (D19).
  - **The every-minute check of occasions reads their bundles, not the whole occasions** (33 MB a day), and reads the open alerts once, not twice.
- **Why:** Supabase counted 7.15 GB out of the free plan's 5 GB from 7 to 29 December, with no guests. pg-boss asks each queue every 2 seconds, and with 43 queues that is about 1,290 empty answers a minute. Measured on production builds of `develop` and of this change, five idle minutes each, on this machine with the seeds, WhatsApp off unless said:

  | | Before | After |
  | --- | --- | --- |
  | Asking for work, in 5 minutes (`pg_stat_statements`) | 6,460 calls | 387 calls |
  | Out of the database a day, encrypted as Supabase sends it | 725 MB | 112 MB |
  | The same with WhatsApp on | | 136 MB |
  | An every-minute job's longest wait once queued | 0.2 s | 0.1 s |

  With every wake-up thrown away on the way, each every-minute job still ran within its minute. Supabase's own graph said about 490 MB a day for staging, which had fewer queues for most of those days. Staging's own `pg_stat_statements` hasn't been read yet: the pull request has the query, for before and after.
- **What is left** (WhatsApp on, before encryption, about 127 MB): pg-boss reading its schedules twice a minute, 21; the every-minute jobs' own queries, 45; asking for work and the rest of pg-boss, about 61.
- **Each new job still costs something:** about 2 MB a day for its queue, less if it is hourly or rarer, and whatever it reads each time it runs. A job that runs each minute reads only the columns it needs.
- **Replaces:** WhatsApp's 1-second asking (#43), and D19's pool of 2 for pg-boss.
