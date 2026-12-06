import { desc, sql } from 'drizzle-orm'
import { testRound } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'

/** GET /api/admin/lab/rounds — sys-admins only (#282): every round, open first, with its counts */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  return getAdminDB().select({
    id: testRound.id, name: testRound.name, kind: testRound.kind, source: testRound.source, dueOn: testRound.dueOn, status: testRound.status, createdAt: testRound.createdAt,
    assignments: sql<number>`(select count(*)::int from test_assignment a where a.round_id = test_round.id)`,
    pending: sql<number>`(select count(*)::int from test_report r join test_assignment a on a.id = r.assignment_id where a.round_id = test_round.id and r.review_status = 'pending')`,
    accepted: sql<number>`(select count(*)::int from test_report r join test_assignment a on a.id = r.assignment_id where a.round_id = test_round.id and r.review_status = 'accepted')`
  }).from(testRound).orderBy(sql`${testRound.status} = 'closed'`, desc(testRound.createdAt))
})
