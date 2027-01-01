import type { PgBoss } from 'pg-boss'
import { chaseAgain } from '../utils/chasers'
import { clearLeavers } from '../utils/dutyRoster'
import { callNext } from '../utils/dutyCalls'
import { tidyIncidents } from '../utils/incidents'
import { FOLLOW_UPS_QUEUE, type FollowUp } from '../utils/followUps'
import { askCarMoneyBack, askGuestAboutCar } from '../utils/rideCars'
import { clearOldDrivers, tellGuestOfDriver, tellMovedDrivers } from '../utils/tripDrivers'

const TIDY_QUEUE = 'tripdays.tidy'

/**
 * Trip days' jobs (#1112): what was asked for, when it is due (`next()`), and
 * once a night the drivers' details whose time is up. Logs booking codes and
 * counts, never a name or a number.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(FOLLOW_UPS_QUEUE))) await boss.createQueue(FOLLOW_UPS_QUEUE, { expireInSeconds: 300 })
      if (!(await boss.getQueue(TIDY_QUEUE))) await boss.createQueue(TIDY_QUEUE, { policy: 'singleton' })
      await boss.work<FollowUp>(FOLLOW_UPS_QUEUE, async (jobs) => {
        for (const { data: j } of jobs) {
          const said = j.do === 'call' ? await callNext(j.call, j.step) : j.do === 'chase' ? await chaseAgain(j.line, j.run, j.n) : j.do === 'ask-guest-car' ? await askGuestAboutCar(j.car) : j.do === 'car-money-back' ? await askCarMoneyBack(j.car) : await tellGuestOfDriver(j.line, j.version, j.waits)
          console.log(`[tripdays] ${j.do}: ${said}`)
        }
      })
      await boss.work(TIDY_QUEUE, async () => {
        const moved = await tellMovedDrivers()
        if (moved) console.log(`[tripdays] ${moved} guests to be told their driver again`)
        await clearLeavers()
        await tidyIncidents()
        const n = await clearOldDrivers()
        if (n) console.log(`[tripdays] ${n} drivers' details taken away`)
      })
      await boss.schedule(TIDY_QUEUE, '23 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[tripdays] Could not start the jobs:', err)
    }
  })
})
