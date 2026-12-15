import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { monthOf } from '../../shared/utils/aiTraffic'

/**
 * Adds one to this month's count for an assistant (#122, D113). A month, a
 * kind and a name only. Never throws: counting must not slow or break the
 * request it rides on, so a failure is logged and dropped.
 */
export async function countAi(kind: 'visit' | 'api' | 'mcp', client: string, now = new Date()): Promise<void> {
  try {
    await getAdminDB().execute(sql`
      insert into ai_traffic (id, month, kind, client, count)
      values (gen_random_uuid(), ${monthOf(now)}, ${kind}, ${client}, 1)
      on conflict (month, kind, client) do update set count = ai_traffic.count + 1, updated_at = now()`)
  }
  catch (e) {
    console.warn(`[ai-traffic] not counted: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}
