import type { PgBoss } from 'pg-boss'
import { ATLAS_DISCOVERY_QUEUE, lookForLeads } from '../utils/atlasDiscovery'

/**
 * Each night at 05:19 Accra time (#1111, D499): last month's report when there
 * is none, what guests looked for, then the pages that wait. One at a time; a
 * look somebody asks for takes its turn. Switched off, as it starts, it only
 * deletes asks past their days. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      // Longer than thirty pages take, six calls of two minutes each at their longest being far past any
      if (!(await boss.getQueue(ATLAS_DISCOVERY_QUEUE))) await boss.createQueue(ATLAS_DISCOVERY_QUEUE, { policy: 'singleton', expireInSeconds: 7200 })
      await boss.work(ATLAS_DISCOVERY_QUEUE, async () => {
        const r = await lookForLeads()
        if (r.pages || r.leads || r.failed || r.report) console.log(`[atlas-leads] ${r.pages} pages read, ${r.leads} leads proposed, ${r.failed} pages gave nothing${r.report ? ', a month\'s report kept' : ''}`)
      })
      await boss.schedule(ATLAS_DISCOVERY_QUEUE, '19 5 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[atlas-leads] Could not start its job:', (err as Error).name)
    }
  })
})
