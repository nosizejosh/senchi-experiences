import type { PgBoss } from 'pg-boss'
import { AROUND_FORGET_QUEUE, forgetOldAround } from '../utils/aroundForget'

/**
 * People around forgets (#935, D387): every night at 03:47 Accra time, names,
 * tables and asks go 30 days (by default) after the trip. A night the server
 * was down for runs once when it is back. Logs a count only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(AROUND_FORGET_QUEUE))) await boss.createQueue(AROUND_FORGET_QUEUE, { policy: 'singleton' })
      await boss.work(AROUND_FORGET_QUEUE, async () => {
        const n = await forgetOldAround()
        if (n) console.log(`[around] forgot ${n} people of past trips`)
      })
      await boss.schedule(AROUND_FORGET_QUEUE, '47 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[around] Could not start the nightly forgetting job:', err)
    }
  })
})
