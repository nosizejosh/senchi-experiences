/**
 * The event log, read the way the checks were written to read the old audit
 * log (#1037, D427). Nothing writes `audit_log` any more; on this connection
 * alone, the name is a view of the events with the words beside them:
 * `target_id` is what an event is about, `details` its facts, words and
 * changes as JSON. It only reads. A new check asks `activity_event` itself.
 */
export async function readTheLog(db) {
  await db.query(`
    CREATE OR REPLACE TEMP VIEW audit_log AS
    SELECT e.id, e.actor_user_id AS user_id, e.action, e.outcome AS status, e.subject_type AS target_type, CASE WHEN e.subject_type = 'platform_setting' AND e.organization_id IS NOT NULL THEN e.subject_id || '@' || e.organization_id ELSE e.subject_id END AS target_id, e.at AS created_at,
      CASE WHEN e.action ~ '^(memory|albums|push_memories)' THEN 'memories' WHEN e.action LIKE 'booking.%' THEN 'booking' WHEN e.kind = 'message' THEN 'messages' ELSE e.kind END AS category,
      replace(replace((coalesce(e.facts, '{}') || jsonb_strip_nulls(jsonb_build_object('about', w.about, 'reason', coalesce(e.facts->>'reason', w.reason), 'error', w.error, 'reference', coalesce(e.facts->>'reference', e.payment_reference))) || CASE WHEN e.change IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('change', e.change) END)::text, '": ', '":'), ', "', ',"') AS details
    FROM public.activity_event e LEFT JOIN public.activity_words w ON w.event_id = e.id`)
}

/** Clears a check's own events up. The log refuses that (#1035), so its triggers are off for this connection alone, and only for a database on this machine */
export async function clearEvents(db, where, params = []) {
  if (!['localhost', '127.0.0.1', '::1'].includes(db.host)) throw new Error('The log is cleared up only on a database on this machine')
  await db.query('SET session_replication_role = replica')
  try { await db.query(`WITH gone AS (DELETE FROM public.activity_event WHERE ${where} RETURNING id) DELETE FROM public.activity_words WHERE event_id IN (SELECT id FROM gone)`, params) }
  finally { await db.query('SET session_replication_role = DEFAULT') }
}
