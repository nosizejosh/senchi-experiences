import type { PgBoss } from 'pg-boss'
import { accraToday, MEASURES_DAILY, MEASURES_HOURLY, workOut, workOutNight } from '../measures/series'

/**
 * The measures' jobs (#1087, D431): each night at 04:17 Accra time, after the
 * jobs that settle money, every measure over dates to the day before, with the
 * days before that again; each hour, how things stand now. A night the server
 * was down for runs once when it is back. Logs counts and names of measures.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      for (const q of [MEASURES_DAILY, MEASURES_HOURLY]) if (!(await boss.getQueue(q))) await boss.createQueue(q, { policy: 'singleton' })
      const said = (what: string, r: Awaited<ReturnType<typeof workOut>>) => console.log(`[rules] measures ${what}: ${r.kept} answers over ${r.days} ${r.days === 1 ? 'day' : 'days'}${r.failed.length ? `; not worked out: ${r.failed.join(', ')}` : ''}`)
      await boss.work(MEASURES_DAILY, async () => said('worked out', await workOutNight()))
      await boss.work(MEASURES_HOURLY, async () => {
        const r = await workOut({ from: accraToday(), to: accraToday(), now: true })
        if (r.failed.length) said('as of now', r)
      })
      await boss.schedule(MEASURES_DAILY, '17 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
      await boss.schedule(MEASURES_HOURLY, '7 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[rules] Could not start the measures\' jobs:', err)
    }
  })
})
