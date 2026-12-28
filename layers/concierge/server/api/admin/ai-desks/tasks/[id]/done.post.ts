import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { trace } from '../../../../../../../activity/server/utils/trace'
import { finishTask } from '../../../../../utils/deskTasks'

/** POST /api/admin/ai-desks/tasks/:id/done — sys-admins only (#1093, D435): a person has seen to what a desk left. It is deleted 30 days later */
export default defineEventHandler(async (event) => {
  const admin = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const done = await finishTask(id, admin.id)
  if (!done) throw createError({ statusCode: 404, statusMessage: 'That task isn\'t waiting any more.' })
  await trace({ action: 'ai.task_done', kind: 'system', level: 'platform', userId: admin.id, subject: { type: 'ai_desk', id: done.desk }, facts: { desk: done.desk, item: id } })
  return { ok: true }
})
