import type { PgBoss } from 'pg-boss'

/**
 * How often the job worker asks the database for work (#1241, D465).
 *
 * pg-boss asks for every queue every 2 seconds unless told otherwise. With
 * about 40 queues that was 1,080 empty answers a minute, about 440 MB a day
 * out of Supabase with nobody on the site. So a job being queued wakes its
 * worker (LISTEN/NOTIFY, which the session pooler on port 5432 carries), and
 * asking is only the safety net for a wake-up that never came: every 25
 * seconds, so a job that runs each minute still runs within it, sooner where
 * a guest is waiting, and every five minutes for a job of the hour or the night.
 */

/** The queues a guest is waiting on: a payment being confirmed, and a WhatsApp answer. Nothing else belongs here */
export const GUEST_QUEUES: ReadonlySet<string> = new Set(['payments.event', 'payments.verify', 'whatsapp.event', 'whatsapp.chat'])

/** A queue whose job runs hourly or less often, by its own schedule: a wake-up lost costs it five minutes, which nobody sees */
export const RARE_SECONDS = 300
export const isRare = (cron: string) => !cron.trim().startsWith('*')

/** Infrastructure, not business rules (D267): settings in the environment, with these defaults */
const seconds = (value: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number(value)
  return value && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export function jobPace(env: Record<string, string | undefined> = process.env) {
  // At most 25: pg-boss reads the schedule every 30 seconds, and the two together must stay under a minute
  const sweep = seconds(env.NUXT_JOBS_POLL_SECONDS, 25, 2, 25)
  const guest = Math.min(sweep, seconds(env.NUXT_JOBS_GUEST_POLL_SECONDS, 10, 1, 25))
  return { sweep, guest }
}

/**
 * What `work()` is told for one queue. The first pace holds if the server
 * never got to listen, the second once it has (a listener lost later comes
 * back by itself within 30 seconds, and this one holds meanwhile). After a job
 * it asks again at once: wake-ups that come while it works count as one, so
 * ten receipts queued together would otherwise go one every 25 seconds.
 */
export function paceFor(queue: string, pace = jobPace(), rare: ReadonlySet<string> = new Set()) {
  return {
    ...(GUEST_QUEUES.has(queue)
      ? { pollingIntervalSeconds: Math.min(2, pace.guest), notifyPollingIntervalSeconds: pace.guest }
      : { pollingIntervalSeconds: rare.has(queue) ? RARE_SECONDS : pace.sweep, notifyPollingIntervalSeconds: rare.has(queue) ? RARE_SECONDS : pace.sweep }),
    burstWhenBatchFull: true
  }
}

/**
 * Every queue's worker gets its pace here, and its queue is set to wake it.
 * Wraps `work()` before the layers register theirs (server/plugins/pgboss.ts),
 * so a new job needs nothing and can't poll at pg-boss's own 2 seconds. Which
 * are rare is read once, from the schedules kept when the server last ran: a
 * job new to this start is asked at the usual pace until the next.
 */
export async function paceJobs(boss: PgBoss, pace = jobPace()): Promise<PgBoss> {
  const schedules = await boss.getSchedules()
  const rare = new Set(schedules.map(s => s.name).filter(name => schedules.every(s => s.name !== name || isRare(s.cron))))
  const work = boss.work.bind(boss) as (...args: unknown[]) => Promise<string>
  boss.work = (async (name: string, ...rest: unknown[]) => {
    const handler = rest.pop()
    // A queue made before this (staging's) has no wake-up yet
    const queue = await boss.getQueue(name)
    if (queue && !queue.notify) await boss.updateQueue(name, { notify: true })
    return work(name, { ...(rest[0] as object | undefined), ...paceFor(name, pace, rare) }, handler)
  }) as typeof boss.work
  return boss
}

/**
 * pg-boss's own housekeeping, which read the whole queue list twice a minute
 * (32 MB a day). Every five minutes is enough to give a job back when the
 * server stopped in the middle of it (after 15 minutes as it is), and every
 * hour for the worker's own copy of the list, which changes only here. The connection is kept between two looks, since
 * opening one costs more than asking.
 */
export const HOUSEKEEPING = {
  useListenNotify: true,
  superviseIntervalSeconds: 300,
  monitorIntervalSeconds: 300,
  queueCacheIntervalSeconds: 3600,
  // Jobs that wait for other jobs: we have none
  flowIntervalSeconds: 300,
  notifyHeartbeatIntervalMs: 30_000,
  idleTimeoutMillis: 90_000
} as const
