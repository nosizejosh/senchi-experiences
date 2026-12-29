import { sql } from 'drizzle-orm'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { aiCaller } from '../../../catalogue/shared/utils/aiTraffic'

/**
 * AI agents' calls to the public API and the MCP server, a number a day
 * (#1036, D426; Josh, 27 December: counts, not events). The day, the way in
 * and the assistant's name: no address, page or person. Counted in memory and
 * written once a minute and at shutdown, as the monthly counts are (D153).
 */
const waiting = new Map<string, number>()

export function countAgentCall(path: string, userAgent: string | undefined, now = new Date()) {
  const way = /^\/api\/v1\//.test(path) ? 'api' : /^\/mcp(?:[/?]|$)/.test(path) ? 'mcp' : null
  if (!way) return
  const key = `${now.toISOString().slice(0, 10)}|${way}|${aiCaller(userAgent)}`
  waiting.set(key, (waiting.get(key) ?? 0) + 1)
}

export async function flushAgentCalls(): Promise<void> {
  if (!waiting.size) return
  const rows = [...waiting]
  waiting.clear()
  try {
    await getAdminDB().execute(sql`insert into agent_call_day (day, way, client, count) values ${sql.join(rows.map(([k, n]) => {
      const [day, way, client] = k.split('|')
      return sql`(${day}::date, ${way}, ${client}, ${n})`
    }), sql`, `)} on conflict (day, way, client) do update set count = agent_call_day.count + excluded.count`)
  }
  catch (err) {
    // Counted again next time
    for (const [k, n] of rows) waiting.set(k, (waiting.get(k) ?? 0) + n)
    console.warn(`[activity] agents' calls kept for the next write: ${String((err as Error).name)}`)
  }
}

/** The last two weeks, newest day first: how many calls each way, and the assistants that said who they are */
export async function agentCallDays() {
  await flushAgentCalls()
  return (await getAdminDB().execute(sql`
    select day::text as day, coalesce(sum(count) filter (where way = 'api'), 0)::int as api, coalesce(sum(count) filter (where way = 'mcp'), 0)::int as mcp,
      coalesce(string_agg(distinct client, ', ') filter (where client <> 'other'), '') as assistants
    from agent_call_day where day > (now() at time zone 'UTC')::date - 14 group by day order by day desc`)).rows as Array<{ day: string, api: number, mcp: number, assistants: string }>
}
