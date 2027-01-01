import type { PgBoss } from 'pg-boss'
import { settleTickets } from '../utils/huntTicketSettle'
import { makeReports } from '../utils/sponsorData'
import { tidyTicketHunts } from '../utils/huntEntry'

export const HUNT_TICKETS_QUEUE = 'hunts.tickets'

/**
 * Public hunts and their sponsors (#1114): every five minutes, what has come
 * to its cutoff is decided, moved or refunded, and a sponsored hunt that is
 * over gets its counts. Places in a hunt that is open follow its bookings, and
 * the names in one long over go (#1336). One run at a time. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(HUNT_TICKETS_QUEUE))) await boss.createQueue(HUNT_TICKETS_QUEUE, { policy: 'singleton', expireInSeconds: 900 })
      await boss.work(HUNT_TICKETS_QUEUE, async () => {
        const t = await settleTickets()
        if (t.decided || t.settled) console.log(`[hunt-tickets] ${t.decided} decided, ${t.settled} bookings gone through`)
        // Its counts before its people are forgotten
        const n = await makeReports()
        if (n) console.log(`[hunt-tickets] ${n} sponsors' reports made`)
        await tidyTicketHunts()
      })
      await boss.schedule(HUNT_TICKETS_QUEUE, '*/5 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[hunt-tickets] Could not start the job:', err)
    }
  })
})
