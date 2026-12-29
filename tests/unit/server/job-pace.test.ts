import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { GUEST_QUEUES, HOUSEKEEPING, jobPace, paceFor, paceJobs } from '../../../server/utils/jobPace'

/**
 * #1241 (D465): 36 queues asked every 2 seconds took 7 GB out of Supabase in
 * three weeks with no guests. No queue goes back to that by being added, and
 * none waits so long that an every-minute job misses its minute.
 */
const root = join(__dirname, '../../..')
const files = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((f) => {
  const p = join(dir, f)
  return statSync(join(root, p)).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []
})
const server = ['server', ...readdirSync(join(root, 'layers')).map(l => `layers/${l}/server`)].flatMap((d) => { try { return files(d) } catch { return [] } })
const text = new Map(server.map(f => [f, readFileSync(join(root, f), 'utf8')]))

describe('how often the job worker asks (D465)', () => {
  it('asks a sweep every 30 seconds and a waiting guest\'s queue every 10, sooner if nothing can wake it', () => {
    expect(paceFor('bookings.holds', jobPace({}))).toEqual({ pollingIntervalSeconds: 30, notifyPollingIntervalSeconds: 30 })
    expect(paceFor('payments.event', jobPace({}))).toEqual({ pollingIntervalSeconds: 2, notifyPollingIntervalSeconds: 10 })
  })

  it('takes the environment\'s, held where every-minute jobs still keep their minute', () => {
    expect(jobPace({ NUXT_JOBS_POLL_SECONDS: '20', NUXT_JOBS_GUEST_POLL_SECONDS: '5' })).toEqual({ sweep: 20, guest: 5 })
    expect(jobPace({ NUXT_JOBS_POLL_SECONDS: '600', NUXT_JOBS_GUEST_POLL_SECONDS: '600' })).toEqual({ sweep: 30, guest: 30 })
    expect(jobPace({ NUXT_JOBS_POLL_SECONDS: '0', NUXT_JOBS_GUEST_POLL_SECONDS: 'soon' })).toEqual({ sweep: 2, guest: 2 })
    expect(jobPace({ NUXT_JOBS_POLL_SECONDS: '', NUXT_JOBS_GUEST_POLL_SECONDS: '' })).toEqual({ sweep: 30, guest: 10 })
    // pg-boss refuses to start a worker whose second is under its first
    for (const s of ['1', '2', '7', '30']) for (const g of ['1', '2', '7', '30']) {
      const p = jobPace({ NUXT_JOBS_POLL_SECONDS: s, NUXT_JOBS_GUEST_POLL_SECONDS: g })
      for (const q of ['bookings.holds', 'payments.event']) expect(paceFor(q, p).notifyPollingIntervalSeconds).toBeGreaterThanOrEqual(paceFor(q, p).pollingIntervalSeconds)
    }
  })

  it('gives every worker its pace, keeps its other options, and sets an older queue to wake it once', async () => {
    const work = vi.fn(async (..._args: unknown[]) => 'w')
    const updateQueue = vi.fn(async () => {})
    const notify: Record<string, boolean> = { 'bookings.holds': false, 'whatsapp.chat': true }
    const boss = paceJobs({ work, updateQueue, getQueue: async (n: string) => ({ name: n, notify: notify[n] }) } as never, { sweep: 30, guest: 10 })
    const look = async () => {}
    await boss.work('bookings.holds', look)
    await boss.work('whatsapp.chat', { batchSize: 5 }, look)
    expect(work.mock.calls).toEqual([
      ['bookings.holds', { pollingIntervalSeconds: 30, notifyPollingIntervalSeconds: 30 }, look],
      ['whatsapp.chat', { batchSize: 5, pollingIntervalSeconds: 2, notifyPollingIntervalSeconds: 10 }, look]
    ])
    expect(updateQueue.mock.calls).toEqual([['bookings.holds', { notify: true }]])
  })

  it('is the only place a pace is set, and wraps the worker before any layer registers a job', () => {
    expect([...text].filter(([f, t]) => /[pP]ollingInterval/.test(t) && f !== 'server/utils/jobPace.ts').map(([f]) => f)).toEqual([])
    expect([...text].filter(([, t]) => /new PgBoss\(/.test(t)).map(([f]) => f)).toEqual(['server/plugins/pgboss.ts'])
    const plugin = text.get('server/plugins/pgboss.ts')!
    expect(plugin).toContain('...HOUSEKEEPING')
    expect(plugin.indexOf('paceJobs(boss')).toBeGreaterThan(plugin.indexOf('await boss.start()'))
    expect(plugin.indexOf('paceJobs(boss')).toBeLessThan(plugin.indexOf('\'pgboss:ready\''))
    expect(HOUSEKEEPING.useListenNotify).toBe(true)
  })

  it('names guests\' queues that exist', () => {
    const all = [...text.entries()].filter(([f]) => f !== 'server/utils/jobPace.ts').map(([, t]) => t).join('\n')
    for (const q of GUEST_QUEUES) expect(all, q).toMatch(new RegExp(`_QUEUE = '${q.replace('.', '\\.')}'`))
  })
})
