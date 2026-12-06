import type { PgBoss } from 'pg-boss'
import { ATTENTION_QUEUE, notifyAttention } from '../utils/attention'

/** Tells Josh about each money item that needs him, as it's raised (#313, D83) */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(ATTENTION_QUEUE))) await boss.createQueue(ATTENTION_QUEUE)
      await boss.work<{ id: string }>(ATTENTION_QUEUE, async (jobs) => {
        for (const job of jobs) console.log(`[attention] ${job.data.id}: ${await notifyAttention(job.data.id)}`)
      })
    }
    catch (err) {
      console.error('[attention] Could not start the attention messages:', err)
    }
  })
})
