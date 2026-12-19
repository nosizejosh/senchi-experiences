import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'
import { syncTestPlans } from '../../../../utils/testPlanFiles'

/**
 * POST /api/admin/lab/plans/sync — sys-admins only (#484, D156). Loads the
 * test plans from the deployed files (docs/test-plans) again: tests matched by
 * number are added or updated, and ones no longer live are retired, never
 * deleted. The server does this by itself when it starts; this is the
 * button for when that failed. Nothing is pasted.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const result = await syncTestPlans({ force: true })
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.plan.load', targetType: 'test_plan', targetId: result.hash, status: 'success', details: JSON.stringify({ plans: result.plans, added: result.added, updated: result.updated, retired: result.retired, skipped: result.skipped.length }) })
  return result
})
