import type { PgBoss } from 'pg-boss'
import { importStarter, STARTER_QUEUE } from '../utils/starterImport'

/** The job that reads the open data in, started from System → Starter places alone (#1306, D480): never on a schedule, never tried again by itself. The run's own row keeps it to one at a time, not the queue: a job left behind by a server that was killed would hold the queue for as long as it may take, and writes nothing once its run has ended */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(STARTER_QUEUE))) await boss.createQueue(STARTER_QUEUE)
      await boss.work<{ run: string }>(STARTER_QUEUE, async (jobs) => { for (const j of jobs) await importStarter(j.data.run) })
    }
    catch (err) {
      console.error('[starter] Could not start the import\'s worker:', (err as Error).name)
    }
  })
})
