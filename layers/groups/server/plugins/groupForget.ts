import type { PgBoss } from 'pg-boss'
import { GROUP_FORGET_QUEUE, forgetOldGroups } from '../utils/groupData'
import { GROUP_ASKS_QUEUE, GROUP_TELL_QUEUE, sendGroupNews, tellOrganisers, type GroupTell } from '../utils/groupAsks'

/**
 * Shared plans forget their people 60 days (by default) after the trip (#99, D160):
 * every night at 03:41 Accra time, members of old groups become "Guest"
 * with no phone or token and their comments are emptied; SMS codes older
 * than a day go. A night the server was down for runs once when it is back.
 * Also the messages of plans people ask to join (#1130, D428): the organisers
 * some minutes after someone asks, once for all who did by then, and whoever
 * asked when they are answered. Logs counts and outcomes only.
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

      // `short`: one waiting job for each plan (its singletonKey), so requests that come together make one message
      if (!(await boss.getQueue(GROUP_ASKS_QUEUE))) await boss.createQueue(GROUP_ASKS_QUEUE, { policy: 'short' })
      await boss.work<{ group: string }>(GROUP_ASKS_QUEUE, async ([job]) => {
        if (!job) return
        const n = await tellOrganisers(job.data.group)
        if (n) console.log(`[groups] a request to join: ${n} ${n === 1 ? 'organiser' : 'organisers'} to tell`)
      })
      if (!(await boss.getQueue(GROUP_TELL_QUEUE))) await boss.createQueue(GROUP_TELL_QUEUE)
      await boss.work<GroupTell>(GROUP_TELL_QUEUE, async ([job]) => {
        if (job) console.log(`[groups] ${await sendGroupNews(job.data)}`)
      })
    }
    catch (err) {
      console.error('[groups] Could not start its jobs:', err)
    }
  })
})
