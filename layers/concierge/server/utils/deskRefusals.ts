import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { AI_DESK_KEEPS } from '../../shared/utils/aiDesks'

export interface DeskRefusal { at: string, why: string, tool: string | null }

/** The last calls the gateway refused, by desk, read from the event log it writes (#1093, D402) */
export async function recentRefusals(): Promise<Record<string, DeskRefusal[]>> {
  const { rows } = await getAdminDB().execute(sql`
    select desk, at, why, tool from (
      select subject_id as desk, at, facts->>'reason' as why, facts->>'tool' as tool, row_number() over (partition by subject_id order by at desc) as n
      from activity_event where action = 'ai.refused' and at > now() - make_interval(days => ${AI_DESK_KEEPS.refusalDays})
    ) r where n <= ${AI_DESK_KEEPS.shown} order by at desc`) as unknown as { rows: Array<{ desk: string, at: string | Date, why: string, tool: string | null }> }
  const out: Record<string, DeskRefusal[]> = {}
  for (const r of rows) (out[r.desk] ??= []).push({ at: new Date(r.at).toISOString(), why: r.why, tool: r.tool })
  return out
}
