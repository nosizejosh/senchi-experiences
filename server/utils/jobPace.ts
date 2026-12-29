import type { PgBoss } from 'pg-boss'

/**
 * How often the job worker asks the database for work (#1241, D465).
 *
 * pg-boss asks for every queue every 2 seconds unless told otherwise. With
 * about 40 queues that was 1,080 empty answers a minute, about 440 MB a day
 * out of Supabase with nobody on the site. So a job being queued wakes its
 * worker (LISTEN/NOTIFY, which the session pooler on port 5432 carries), and
 * asking is only the safety net for a wake-up that never came: every 30
 * seconds, so a job that runs each minute still runs within it, and sooner
 * where a guest is waiting.
 */

/** The queues a guest is waiting on: a payment being confirmed, and a WhatsApp answer. Nothing else belongs here */
export const GUEST_QUEUES: ReadonlySet<string> = new Set(['payments.event', 'payments.verify', 'whatsapp.event', 'whatsapp.chat'])

/** Infrastructure, not business rules (D267): settings in the environment, with these defaults */
const seconds = (value: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number(value)
  return value && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export function jobPace(env: Record<string, string | undefined> = process.env) {
  // At most 30: the schedule is read every 30 seconds, so a longer wait would let an every-minute job miss its minute
  const sweep = seconds(env.NUXT_JOBS_POLL_SECONDS, 30, 2, 30)
  const guest = Math.min(sweep, seconds(env.NUXT_JOBS_GUEST_POLL_SECONDS, 10, 1, 30))
  return { sweep, guest }
}

/** What `work()` is told for one queue. `pollingIntervalSeconds` holds while the listener isn't there, the other while it is */
export function paceFor(queue: string, pace = jobPace()) {
  return GUEST_QUEUES.has(queue)
    ? { pollingIntervalSeconds: Math.min(2, pace.guest), notifyPollingIntervalSeconds: pace.guest }
    : { pollingIntervalSeconds: pace.sweep, notifyPollingIntervalSeconds: pace.sweep }
}

/**
 * Every queue's worker gets its pace here, and its queue is set to wake it.
 * Wraps `work()` before the layers register theirs (server/plugins/pgboss.ts),
 * so a new job needs nothing and can't poll at pg-boss's own 2 seconds.
 */
export function paceJobs(boss: PgBoss, pace = jobPace()): PgBoss {
  const work = boss.work.bind(boss) as (...args: unknown[]) => Promise<string>
  boss.work = (async (name: string, ...rest: unknown[]) => {
    const handler = rest.pop()
    // A queue made before this (staging's) has no wake-up yet
    const queue = await boss.getQueue(name)
    if (queue && !queue.notify) await boss.updateQueue(name, { notify: true })
    return work(name, { ...(rest[0] as object | undefined), ...paceFor(name, pace) }, handler)
  }) as typeof boss.work
  return boss
}

/**
 * pg-boss's own housekeeping, which read the whole queue list twice a minute
 * (32 MB a day). Every five minutes is enough: it gives a job back when the
 * server stopped in the middle of it (after 15 minutes as it is), and keeps
 * counts nobody reads. The connection is kept between two looks, since
 * opening one costs more than asking.
 */
export const HOUSEKEEPING = {
  useListenNotify: true,
  superviseIntervalSeconds: 300,
  monitorIntervalSeconds: 300,
  queueCacheIntervalSeconds: 300,
  // Jobs that wait for other jobs: we have none
  flowIntervalSeconds: 300,
  notifyHeartbeatIntervalMs: 30_000,
  idleTimeoutMillis: 90_000
} as const
