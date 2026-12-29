import type { PgBoss } from 'pg-boss'
import { workOutNow } from '../measures/series'
import { riskTasksNow, seedRegister } from '../utils/riskRegister'

export const RISK_TASKS = 'rules.risk-tasks'

/**
 * The register's job (#1125, D448): each morning at 06:47 Accra time, after
 * the measures, a task for each review and each paper that is due, and an end
 * to those that aren't. It also puts in the plan's risks that aren't there
 * yet, so it runs once when the server starts too. Doing it twice changes nothing.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(RISK_TASKS))) await boss.createQueue(RISK_TASKS, { policy: 'singleton', retryLimit: 5, retryDelay: 20 })
      await boss.work(RISK_TASKS, async () => {
        const { added } = await seedRegister()
        const { opened, done } = await riskTasksNow()
        await workOutNow('risk_review')
        if (added || opened || done) console.log(`[rules] risk register: ${added} added, ${opened} tasks opened, ${done} ended`)
      })
      await boss.schedule(RISK_TASKS, '47 6 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
      await boss.send(RISK_TASKS, {})
    }
    catch (err) {
      console.error('[rules] Could not start the risk register\'s job:', err)
    }
  })
})
