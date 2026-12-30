import type { PgBoss } from 'pg-boss'
import { CORRECTIVE_QUEUE, lookForFailures } from '../utils/correctiveActionLook'

/**
 * The corrective actions' look (#1126, D478): each hour at 57 minutes past,
 * after the measures (:07) and the playbooks (:52). One at a time; a look
 * somebody asks for takes its turn. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(CORRECTIVE_QUEUE))) await boss.createQueue(CORRECTIVE_QUEUE, { policy: 'singleton', expireInSeconds: 600 })
      await boss.work<{ all?: boolean }>(CORRECTIVE_QUEUE, async ([job]) => {
        const r = await lookForFailures({ all: !!job?.data?.all })
        if (r.opened || r.back || r.held || r.asked) console.log(`[rules] corrective actions: ${r.opened} opened, ${r.back} came back, ${r.held} held, ${r.asked} to check by hand`)
      })
      await boss.schedule(CORRECTIVE_QUEUE, '57 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[rules] Could not start the corrective actions\' job:', err)
    }
  })
})
