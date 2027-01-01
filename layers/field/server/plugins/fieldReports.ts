import type { PgBoss } from 'pg-boss'
import { scoutMissed } from '../utils/checkIns'
import { FIELD_REPORTS_QUEUE, type FieldReportJob } from '../utils/fieldReportJobs'
import { dropReportPhoto, tidyFieldReports } from '../utils/fieldReportPhotos'
import { reportIsLate, tellOfReport } from '../utils/fieldReports'
import { dropOldSorting, FIELD_WEEK_QUEUE, sortWeek } from '../utils/fieldReportWeek'

const TIDY = 'field.reports-tidy'

/** Field reports' jobs (#1108): who hears of one, its time running out, a scout who isn't back, every night what is past its time (04:19 Accra), and each Monday at 04:43 the week sorted by what it was about (#1328). Logs what came of each, never a name, a place or a word */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(FIELD_REPORTS_QUEUE))) await boss.createQueue(FIELD_REPORTS_QUEUE, { expireInSeconds: 300 })
      if (!(await boss.getQueue(TIDY))) await boss.createQueue(TIDY, { policy: 'singleton' })
      await boss.work<FieldReportJob>(FIELD_REPORTS_QUEUE, async (jobs) => {
        for (const { data: j } of jobs) {
          const said = j.do === 'tell' ? await tellOfReport(j.report) : j.do === 'late' ? await reportIsLate(j.report) : j.do === 'missed' ? await scoutMissed(j.checkIn) : await dropReportPhoto(j)
          console.log(`[field] ${j.do}: ${said}`)
        }
      })
      // One at a time: a sorting somebody asks for takes its turn. Longer than six model calls of two minutes each
      if (!(await boss.getQueue(FIELD_WEEK_QUEUE))) await boss.createQueue(FIELD_WEEK_QUEUE, { policy: 'singleton', expireInSeconds: 900 })
      await boss.work<{ byHand?: boolean }>(FIELD_WEEK_QUEUE, async (jobs) => {
        for (const { data } of jobs) console.log(`[field] the week's reports: ${await sortWeek(data?.byHand === true)}`)
      })
      await boss.schedule(FIELD_WEEK_QUEUE, '43 4 * * 1', {}, { tz: 'Africa/Accra', missed: 'once' })
      await boss.work(TIDY, async () => {
        const n = await tidyFieldReports()
        await dropOldSorting()
        if (n.places || n.reports) console.log(`[field] ${n.places} places and ${n.reports} reports' words deleted, their time being up`)
      })
      await boss.schedule(TIDY, '19 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[field] Could not start the reports\' jobs:', err)
    }
  })
})
