import type { PgBoss } from 'pg-boss'
import { WEATHER_QUEUE, checkWeather, weatherConfig } from '../utils/weatherPlans'

/**
 * Weather-aware plans (#135, D181): every hour at 17 minutes past (Accra
 * time), forecasts for the outdoor stops of trips in the next 7 days, and a
 * warning to the guest when one crosses the partner's lines. Only while
 * NUXT_WEATHER_USER_AGENT is set. Logs booking codes and products only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(WEATHER_QUEUE))) await boss.createQueue(WEATHER_QUEUE, { policy: 'singleton' })
      await boss.work(WEATHER_QUEUE, async () => {
        if (!weatherConfig().on) return
        for (const line of await checkWeather()) console.log(`[weather] ${line}`)
      })
      await boss.schedule(WEATHER_QUEUE, '17 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[weather] Could not start the forecast job:', err)
    }
  })
})
