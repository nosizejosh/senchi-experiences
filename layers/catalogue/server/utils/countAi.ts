import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { monthOf } from '../../shared/utils/aiTraffic'
import { aiTally, type AiCount } from './aiTally'

/** One upsert for every row: each row's number is added to what the table has */
async function writeCounts(rows: AiCount[]): Promise<void> {
  const values = sql.join(rows.map(r => sql`(gen_random_uuid(), ${r.month}::date, ${r.kind}, ${r.client}, ${r.n})`), sql`, `)
  await getAdminDB().execute(sql`
    insert into ai_traffic (id, month, kind, client, count) values ${values}
    on conflict (month, kind, client) do update set count = ai_traffic.count + excluded.count, updated_at = now()`)
}

/** API and MCP calls, counted in memory per process and written once a minute (#414, D153) */
const calls = aiTally(writeCounts)

/**
 * Adds one to this month's count for an assistant (#122, D113). A month, a
 * kind and a name only. Never throws: counting must not slow or break the
 * request it rides on. Calls to /api/v1 and the MCP server are counted in
 * memory and written by `flushAiCounts()` (once a minute, on shutdown, and
 * before System → AI and agents reads them); a visit, at most 10 a minute
 * per address, is written at once.
 */
export async function countAi(kind: 'visit' | 'api' | 'mcp', client: string, now = new Date()): Promise<void> {
  if (kind !== 'visit') {
    calls.add(kind, client, now)
    return
  }
  try {
    await writeCounts([{ month: monthOf(now), kind, client, n: 1 }])
  }
  catch (e) {
    console.warn(`[ai-traffic] not counted: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}

/** Writes the calls counted since the last flush. Never throws: what fails stays counted for the next one */
export async function flushAiCounts(): Promise<void> {
  try {
    await calls.flush()
  }
  catch (e) {
    console.warn(`[ai-traffic] calls kept for the next write: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}
