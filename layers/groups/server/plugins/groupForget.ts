import type { PgBoss } from 'pg-boss'
import { GROUP_FORGET_QUEUE, forgetOldGroups } from '../utils/groupData'

/**
 * Shared plans forget their people 60 days (by default) after the trip (#99, D160):
 * every night at 03:41 Accra time, members of old groups become "Guest"
 * with no phone or token and their comments are emptied; SMS codes older
 * than a day go. A night the server was down for runs once when it is back.
 * Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(GROUP_FORGET_QUEUE))) await boss.createQueue(GROUP_FORGET_QUEUE, { policy: 'singleton' })
      await boss.work(GROUP_FORGET_QUEUE, async () => {
        const r = await forgetOldGroups()
        console.log(`[groups] forgot ${r.members} people in ${r.groups} past plans; ${r.codes} old codes removed`)
      })
      await boss.schedule(GROUP_FORGET_QUEUE, '41 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[groups] Could not start the nightly forgetting job:', err)
    }
  })
})
