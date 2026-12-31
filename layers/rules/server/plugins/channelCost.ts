import type { PgBoss } from 'pg-boss'
import { CHANNEL_COST_QUEUE, readMetaSpend } from '../utils/channelCost'

/**
 * Meta's spend, read each morning at 06:12 before the measures are worked out
 * (06:37), so the playbooks' look at 06:52 has it (#1097, D502). It asks Meta
 * nothing while Channel cost is off or no token is set. One at a time; logs
 * counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(CHANNEL_COST_QUEUE))) await boss.createQueue(CHANNEL_COST_QUEUE, { policy: 'singleton', expireInSeconds: 900 })
      await boss.work(CHANNEL_COST_QUEUE, async ([job]) => {
        const r = await readMetaSpend(job?.signal)
        if (r.read || r.failed) console.log(`[rules] ad spend read from Meta: ${r.read} campaigns${r.failed ? `, ${r.failed} not read` : ''}`)
      })
      await boss.schedule(CHANNEL_COST_QUEUE, '12 6 * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[rules] Could not start the job that reads ad spend:', (err as Error).name)
    }
  })
})
