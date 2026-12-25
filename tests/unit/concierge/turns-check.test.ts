/**
 * #714: System → Concierge let a conversation run to 50 messages while the
 * database refused the 41st. The check's top is the setting's top.
 */
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { CONCIERGE_LIMIT_RULES } from '../../../layers/concierge/shared/utils/conciergeRules'
import { conciergeConversation } from '../../../server/database/schema/concierge'

describe('concierge conversation length', () => {
  it('the database takes as many messages as the setting allows', () => {
    const turns = getTableConfig(conciergeConversation).checks.find(c => c.name.startsWith('concierge_conversation_turns'))!
    const top = Number(new PgDialect().sqlToQuery(turns.value).sql.match(/<= (\d+)/)![1])
    const field = CONCIERGE_LIMIT_RULES.fields.find(f => f.key === 'turnsPerConversation') as { max: number }
    expect(top).toBe(field.max)
  })
})
