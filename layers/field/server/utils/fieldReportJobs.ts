import { sql } from 'drizzle-orm'
import { fromDrizzle } from 'pg-boss'
import { usePgBoss } from '~~/server/plugins/pgboss'

/** What field reports do next (#1108): each a job asked for when it is known, for the moment it is due (D465). One that finds its reason gone does nothing */
export const FIELD_REPORTS_QUEUE = 'field.reports'
export type FieldReportJob =
  /** Whoever it goes to hears of it */
  | { do: 'tell', report: string }
  /** Its time is up */
  | { do: 'late', report: string }
  /** The scout should be back by now */
  | { do: 'missed', checkIn: string }
  /** A picture with no report pointing at it goes from the store */
  | { do: 'drop-photo', organizationId: string, report: string, photo: string }

/** `tx`: kept or lost with the change that asks for it. Tried for about two days, as a scout's other photos are */
export async function nextForReports(job: FieldReportJob, at: Date | null, tx: Parameters<typeof fromDrizzle>[0]) {
  await (await usePgBoss()).send(FIELD_REPORTS_QUEUE, job, { db: fromDrizzle(tx, sql), startAfter: at ?? 0, retryLimit: 14, retryDelay: 10, retryBackoff: true })
}
