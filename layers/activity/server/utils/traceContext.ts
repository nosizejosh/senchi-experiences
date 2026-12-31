import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { PgBoss } from 'pg-boss'
import { isActivityId, type ActivityActorKind } from '../../shared/utils/activity'

/**
 * What an event belongs to, carried from the request or the job that started
 * it (#990), so no caller passes it along: the request id, the job and its
 * run, the Paystack notice being worked through, and the way in.
 */
export interface TraceContext {
  requestId?: string
  /** The path without its query: which organisation's page asked, and by which way in */
  path?: string
  job?: string
  jobRunId?: string
  webhookEventId?: string
  /** Who is signed in, asked for only when a caller on staff's own routes didn't say */
  signedIn?: () => Promise<string | null>
}

const store = new AsyncLocalStorage<TraceContext>()
export const traceContext = (): TraceContext => store.getStore() ?? {}
export const inTraceContext = <T>(c: TraceContext, fn: () => T): T => store.run(c, fn)

/** The context of one request. One made by the server to itself while drawing a page keeps the page's id */
export const requestContext = (path: string, signedIn?: () => Promise<string | null>): TraceContext => ({ ...traceContext(), requestId: traceContext().requestId ?? randomUUID(), path: path.split('?')[0]!, ...(signedIn ? { signedIn } : {}) })

/** Staff's and partners' own routes, and Better-Auth's for a team: nobody but someone signed in gets through them */
export const isStaffRoute = (path: string | undefined) => /^\/api\/(?:(?:host|partner|admin|org|trip-days)|auth\/organization)\//.test(path ?? '')

/** The queue whose jobs carry a stored Paystack notice (`payment_event.id`) */
const NOTICE_QUEUE = 'payments.event'

/**
 * Every job's events carry its queue and run. Wraps `work()` before the
 * layers register theirs (server/plugins/pgboss.ts), so a new job needs
 * nothing. A batch of several has no single run: the queue alone.
 */
export function traceJobs(boss: PgBoss): PgBoss {
  const work = boss.work.bind(boss) as (...args: unknown[]) => Promise<string>
  boss.work = ((name: string, ...rest: unknown[]) => {
    const handler = rest.pop() as (jobs: Array<{ id: string, data?: unknown }>) => Promise<unknown>
    return work(name, ...rest, (jobs: Array<{ id: string, data?: unknown }>) => {
      const one = jobs.length === 1 ? jobs[0]! : null
      const notice = name === NOTICE_QUEUE ? (one?.data as { id?: string } | undefined)?.id : undefined
      return inTraceContext({ job: name, ...(one && isActivityId(one.id) ? { jobRunId: one.id } : {}), ...(isActivityId(notice) ? { webhookEventId: notice } : {}) }, () => handler(jobs))
    })
  }) as typeof boss.work
  return boss
}

/** Who did it when nobody was signed in, from the way in. The guest is named by the booking the event is about, never here */
export function actorFrom(c: TraceContext): { kind: ActivityActorKind, ref: string | null } {
  if (c.job) return { kind: 'job', ref: c.job }
  const p = c.path ?? ''
  if (/^\/api\/payments\/webhooks\//.test(p)) return { kind: 'system', ref: 'paystack' }
  if (/^\/api\/whatsapp\//.test(p)) return { kind: 'system', ref: 'whatsapp' }
  if (/^\/api\/v1\//.test(p)) return { kind: 'agent', ref: 'api' }
  if (/^\/mcp\b/.test(p)) return { kind: 'agent', ref: 'mcp' }
  // A desk outside the app, by its token (#1092)
  if (/^\/api\/ops(?:\/|$)/.test(p)) return { kind: 'agent', ref: 'ops' }
  // Whoever it was, it wasn't the guest
  if (!p || isStaffRoute(p)) return { kind: 'system', ref: null }
  return { kind: 'guest', ref: null }
}

/** The organisation whose page or route this is, by its address: /api/host/<slug>/…, /api/partner/<slug>/… */
export function orgInPath(c: TraceContext): { slug: string, as: 'host' | 'partner' } | null {
  const m = /^\/api\/(host|partner)\/([a-z0-9][a-z0-9-]{0,80})(?:\/|$)/.exec(c.path ?? '')
  return m ? { as: m[1] as 'host' | 'partner', slug: m[2]! } : null
}
