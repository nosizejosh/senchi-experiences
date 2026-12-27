import type { PgBoss } from 'pg-boss'
import { AROUND_FORGET_QUEUE, forgetOldAround } from '../utils/aroundForget'
import { AROUND_REPORTS_QUEUE, sendReportAlerts } from '../utils/aroundReports'
import { AROUND_TELL_QUEUE, sendAroundNews, type Tell } from '../utils/aroundTell'

/**
 * People around's jobs: forgetting every night at 03:47 Accra time (#935,
 * D387), the two messages to guests (#982, D410), and telling the team of
 * reports, at once and every ten minutes for any that were missed (D409).
 * They log counts, booking codes and outcomes only.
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

      if (!(await boss.getQueue(AROUND_TELL_QUEUE))) await boss.createQueue(AROUND_TELL_QUEUE)
      await boss.work<Tell>(AROUND_TELL_QUEUE, async ([job]) => {
        if (job) console.log(`[around] ${await sendAroundNews(job.data)}`)
      })

      if (!(await boss.getQueue(AROUND_REPORTS_QUEUE))) await boss.createQueue(AROUND_REPORTS_QUEUE, { policy: 'singleton' })
      await boss.work(AROUND_REPORTS_QUEUE, async () => {
        const n = await sendReportAlerts()
        if (n) console.log(`[around] told the team of ${n} ${n === 1 ? 'report' : 'reports'}`)
      })
      await boss.schedule(AROUND_REPORTS_QUEUE, '*/10 * * * *')
    }
    catch (err) {
      console.error('[around] Could not start its jobs:', err)
    }
  })
})
