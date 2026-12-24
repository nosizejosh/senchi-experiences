import type { PgBoss } from 'pg-boss'
import { readDueFeeds } from '../utils/channelSync'
import { scanClashes, tellHosts } from '../utils/stayClashes'

const QUEUE = 'channels.sync'

/**
 * Every five minutes (#65, D316): read the channel calendars that are due
 * (each host's `readMinutes`), look for nights with more parties than rooms,
 * whatever sold them, and tell each host once.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(QUEUE))) await boss.createQueue(QUEUE, { policy: 'singleton' })
      await boss.work(QUEUE, async () => {
        // Each on its own: a channel or a scan that fails never keeps a host from being told
        const step = <T>(what: string, run: () => Promise<T>, none: T) => run().catch((err: Error) => {
          console.error(`[channels] ${what} failed: ${String(err?.message ?? err).slice(0, 120)}`)
          return none
        })
        const r = await step('reading', () => readDueFeeds(), { read: 0, failed: 0 })
        const c = await step('looking for nights sold twice', () => scanClashes(), { found: 0, opened: 0, resolved: 0 })
        const t = await step('telling hosts', () => tellHosts(), { told: 0, notSent: 0 })
        if (r.failed || c.opened || c.resolved || t.told || t.notSent) console.log(`[channels] ${r.read} calendars read, ${r.failed} not; nights sold twice: ${c.found} (${c.opened} new, ${c.resolved} over); ${t.told} hosts told, ${t.notSent} not`)
      })
      await boss.schedule(QUEUE, '*/5 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[channels] Could not start the channel calendars:', err)
    }
  })
})
