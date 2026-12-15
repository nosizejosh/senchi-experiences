/**
 * AI assistants as a way in (#122, D113): monthly counts only. A visit a
 * guest's browser says came from an assistant, and each call to the public
 * API by the assistant its user agent names. No address, user agent string,
 * page or person is stored: a month, a kind, an assistant and a number.
 *
 * A platform table (no organization_id). RLS is on with no policy; only the
 * server writes it, and sys-admins read it through /api/admin/ai-traffic.
 */
import { check, date, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'

export const aiTraffic = pgTable('ai_traffic', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The first day of the month (UTC) */
  month: date('month').notNull(),
  /** visit: a guest arrived from an assistant; api: a call to /api/v1; mcp kept for the MCP server (#116) */
  kind: text('kind').notNull(),
  /** The assistant's tag (chatgpt.com, claude.ai…) or other */
  client: text('client').notNull(),
  count: integer('count').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  uniqueIndex('ai_traffic_month_kind_client_unique').on(t.month, t.kind, t.client),
  check('ai_traffic_kind_check', sql`${t.kind} in ('visit', 'api', 'mcp')`),
  check('ai_traffic_client_check', sql`${t.client} ~ '^[a-z0-9._-]{1,40}$'`),
  check('ai_traffic_count_check', sql`${t.count} >= 0`)
])
