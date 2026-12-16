import type { PgBoss } from 'pg-boss'

/**
 * Partner checks job (#136, D167): every night at 00:20 Ghana time, and once
 * at start, take off sale any published product whose required checks are
 * not all in date (a licence that ran out at midnight stops selling before
 * the morning). Each is audited and shows on the host's Home.
 */
export const PARTNER_CHECK_QUEUE = 'catalogue.partner-checks'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PARTNER_CHECK_QUEUE))) await boss.createQueue(PARTNER_CHECK_QUEUE)
      await boss.work(PARTNER_CHECK_QUEUE, async () => {
        const off = await unpublishOutOfDate({ reason: 'check ran out' })
        if (off.length) console.log(`[partner-checks] ${off.length} product(s) taken off sale: a required check ran out`)
      })
      await boss.schedule(PARTNER_CHECK_QUEUE, '20 0 * * *', {}, { tz: 'Africa/Accra' })
      await boss.send(PARTNER_CHECK_QUEUE, {})
    }
    catch (err) {
      console.error('[partner-checks] Could not start the partner checks job:', err)
    }
  })
})
