import type { PgBoss } from 'pg-boss'
import { readDueFeeds } from '../utils/channelSync'
import { scanClashes, tellHosts } from '../utils/stayClashes'

const QUEUE = 'channels.sync'

/**
 * Every five minutes (#65, D283): read the channel calendars that are due
 * (each host's `readMinutes`), look for nights with more parties than rooms,
 * whatever sold them, and tell each host once.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(QUEUE))) await boss.createQueue(QUEUE, { policy: 'singleton' })
      await boss.work(QUEUE, async () => {
        const r = await readDueFeeds()
        const c = await scanClashes()
        const t = await tellHosts()
        if (r.failed || c.opened || c.resolved || t.told || t.notSent) console.log(`[channels] ${r.read} calendars read, ${r.failed} not; nights sold twice: ${c.found} (${c.opened} new, ${c.resolved} over); ${t.told} hosts told, ${t.notSent} not`)
      })
      await boss.schedule(QUEUE, '*/5 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[channels] Could not start the channel calendars:', err)
    }
  })
})
