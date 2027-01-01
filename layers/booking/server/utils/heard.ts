import { sql, type SQL } from 'drizzle-orm'

/**
 * Whether a partner may know of a stop (#1007, D462), so must be told when it
 * moves or is called off: one of the messages about it went, a text went in
 * place of WhatsApp's, the server stopped while sending it, or a person was
 * asked to call them (`raiseUntold()`). One only refused, with nobody asked to
 * call, hasn't reached them. `subject`: one message alone, where a line can have
 * several of a kind (#1155).
 */
export const mayHaveHeard = (line: SQL, kinds: string[], subject?: string | SQL): SQL => {
  const list = sql.join(kinds.map(k => sql`${k}`), sql`, `)
  return sql`(exists (select 1 from message_log m where m.line_id = ${line} and m.kind in (${list})${subject ? sql` and m.subject = ${subject}` : sql``}
      and (m.status not in ('failed', 'no_address', 'not_configured') or m.cover in ('sent', 'delivered', 'read', 'unclear', 'held')))
    or exists (select 1 from money_attention a where ${sql.join(kinds.map(k => subject ? sql`a.dedupe_key = ${`untold:${k}:`} || ${subject}::text` : sql`a.dedupe_key like ${`untold:${k}:`} || (${line})::text || '%'`), sql` or `)}))`
}
