import type { PgBoss } from 'pg-boss'
import { runCodeJobs } from '../utils/referrals'

export const CODES_QUEUE = 'codes.hourly'

/**
 * Referral codes and affiliates (#62, D171), every hour at 20 past: gives
 * guests who earned one their referral code, gives referrers their gift card
 * once a friend's trip is done, and records affiliates' earnings on completed
 * trips. Each step is safe to run twice.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(CODES_QUEUE))) await boss.createQueue(CODES_QUEUE)
      await boss.work(CODES_QUEUE, async () => {
        console.log(`[codes] ${await runCodeJobs()}`)
      })
      await boss.schedule(CODES_QUEUE, '20 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[codes] Could not start the code jobs:', err)
    }
  })
})
