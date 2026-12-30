import type { PgBoss } from 'pg-boss'
import { lookAtPlaybooks, PLAYBOOKS_QUEUE } from '../playbooks/run'

/**
 * The playbooks' look (#1089, D449): each hour at 52 minutes past, once the
 * hour's measures (:07) and the morning's (06:37) are worked out. One at a
 * time; a look somebody asks for takes its turn. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PLAYBOOKS_QUEUE))) await boss.createQueue(PLAYBOOKS_QUEUE, { policy: 'singleton', expireInSeconds: 600 })
      await boss.work<{ at?: string }>(PLAYBOOKS_QUEUE, async (jobs) => {
        // The database's clock woke it, and this server's may be a little behind: a look asked for at 18:00 is never made at 17:59
        const r = await lookAtPlaybooks(new Date(Math.max(Date.now(), ...jobs.map(j => Date.parse(j.data?.at ?? '') || 0))))
        if (r.started || r.ended || r.failed) console.log(`[rules] playbooks: ${r.started} started, ${r.ended} over${r.failed ? `, ${r.failed} not looked at` : ''}`)
      })
      await boss.schedule(PLAYBOOKS_QUEUE, '52 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[rules] Could not start the playbooks\' job:', err)
    }
  })
})
