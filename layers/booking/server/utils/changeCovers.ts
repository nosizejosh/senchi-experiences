import { sql, type SQL } from 'drizzle-orm'

/**
 * Whether a weather change (`weather_change c`) moves this stop: it was asked
 * for it, or for another stop of the last day and takes this one along
 * (`priced.also`, #1008, D463). Every look for a stop's change goes through
 * here, so one asked with another is never asked, moved or priced twice.
 */
export const changeCovers = (line: SQL, c: SQL = sql`c`): SQL =>
  sql`(${c}.line_id = ${line} or coalesce(${c}.priced->'also' @> jsonb_build_array(jsonb_build_object('lineId', (${line})::text)), false))`
