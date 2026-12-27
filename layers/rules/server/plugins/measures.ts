import type { PgBoss } from 'pg-boss'
import { MEASURES_DAILY, MEASURES_HOURLY, runMeasures, runMeasuresNow, type MeasuresJob } from '../measures/series'

/** How long a run may take before pg-boss calls it lost and stops it. A night is a minute or two with one host */
const RUN_SECONDS = { night: 7200, hour: 900 }

/**
 * The measures' jobs (#1087, D431): each morning at 06:37 Accra time, after
 * Monday's payout list (06:07), every measure over dates to the day before, with the
 * days before that again; each hour, how things stand now. A night the server
 * was down for runs once when it is back. Logs counts and names of measures.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      // One run at a time: the night's and one somebody asked for take turns, so an older answer is never saved over a newer one
      if (!(await boss.getQueue(MEASURES_DAILY))) await boss.createQueue(MEASURES_DAILY, { policy: 'singleton', expireInSeconds: RUN_SECONDS.night })
      if (!(await boss.getQueue(MEASURES_HOURLY))) await boss.createQueue(MEASURES_HOURLY, { policy: 'singleton', expireInSeconds: RUN_SECONDS.hour })
      await boss.work<MeasuresJob>(MEASURES_DAILY, async ([job]) => runMeasures(job?.data ?? {}, job?.signal))
      await boss.work(MEASURES_HOURLY, async ([job]) => runMeasuresNow(job?.signal))
      await boss.schedule(MEASURES_DAILY, '37 6 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
      await boss.schedule(MEASURES_HOURLY, '7 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[rules] Could not start the measures\' jobs:', err)
    }
  })
})
