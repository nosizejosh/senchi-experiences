import type { PgBoss } from 'pg-boss'
import { importStarter, STARTER_QUEUE } from '../utils/starterImport'

/** The job that reads the open data in, started from System → Starter places alone (#1306, D480): one at a time, never on a schedule, never tried again by itself */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(STARTER_QUEUE))) await boss.createQueue(STARTER_QUEUE, { policy: 'singleton' })
      await boss.work<{ run: string }>(STARTER_QUEUE, async (jobs) => { for (const j of jobs) await importStarter(j.data.run) })
    }
    catch (err) {
      console.error('[starter] Could not start the import\'s worker:', (err as Error).name)
    }
  })
})
