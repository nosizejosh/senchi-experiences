import type { PgBoss } from 'pg-boss'
import { dropGateCopies, GATE_COPIES_QUEUE } from '../utils/gatePhoto'
import { clearOldGuestGates } from '../utils/guestGate'

const CLEAR_QUEUE = 'gates.guests-clear'
/** Gates' photos, deleted once no gate has them; and every night at 03:41 Accra time, guests' own gates once their trips are over (#1307, D484). Logs counts only */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(GATE_COPIES_QUEUE))) await boss.createQueue(GATE_COPIES_QUEUE)
      await boss.work<Parameters<typeof dropGateCopies>[0]>(GATE_COPIES_QUEUE, async ([job]) => { if (job) await dropGateCopies(job.data) })
      if (!(await boss.getQueue(CLEAR_QUEUE))) await boss.createQueue(CLEAR_QUEUE, { policy: 'singleton' })
      await boss.work(CLEAR_QUEUE, async () => { console.log(`[gates] ${await clearOldGuestGates()} guests' gates cleared after their trips`) })
      await boss.schedule(CLEAR_QUEUE, '41 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[gates] Could not start the gates\' jobs:', err)
    }
  })
})
