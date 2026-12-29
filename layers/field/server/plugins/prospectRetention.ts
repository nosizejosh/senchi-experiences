import type { PgBoss } from 'pg-boss'
import { dropCopies, PHOTO_COPIES_QUEUE } from '../utils/photoCopies'
import { PROSPECT_RETENTION_QUEUE, runProspectRetention } from '../utils/prospectClear'

/** Scouts' photos' copies, deleted once nothing points at them; and every night at 04:07 Accra time (#1139): businesses scouts found, past the months they are kept, are cleared for good. A night the server was down for runs once when it is back. Logs counts only */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PHOTO_COPIES_QUEUE))) await boss.createQueue(PHOTO_COPIES_QUEUE)
      await boss.work<Parameters<typeof dropCopies>[0]>(PHOTO_COPIES_QUEUE, async ([job]) => { if (job) await dropCopies(job.data) })
      if (!(await boss.getQueue(PROSPECT_RETENTION_QUEUE))) await boss.createQueue(PROSPECT_RETENTION_QUEUE, { policy: 'singleton' })
      await boss.work(PROSPECT_RETENTION_QUEUE, async () => {
        const r = await runProspectRetention()
        console.log(`[scouts] ${r.cleared} prospects past their time cleared; ${r.left} left for tomorrow`)
      })
      await boss.schedule(PROSPECT_RETENTION_QUEUE, '7 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[scouts] Could not start the nightly clear-out:', err)
    }
  })
})
