import { GROUP_CODE } from '../../../../../groups/shared/utils/groupPlan'
import { requireFileAdmin } from '../../../../../files/server/utils/orgFiles'
import { destroyMemory } from '../../../utils/destroyMemory'
import { albumGroup, albumItem } from '../../../utils/memoryData'
import { memoryStorage } from '../../../utils/memoryStore'

/**
 * POST /api/admin/memories/remove — remove one album item reported for
 * abuse (#133, D208): { address, confirm: true }, the item's address as a
 * member sent it (/api/memories/<code>/items/<id>). A sys-admin with two-step
 * sign-in, through destroyMemory() like a member's removal; the item is
 * never shown here, and the audit keeps ids only. 404 for an address that
 * isn't an item.
 */
export default defineEventHandler(async (event) => {
  const user = await requireFileAdmin(event, { twoStep: true })
  const body = (await readBody(event).catch(() => null)) as { address?: unknown, confirm?: unknown } | null
  if (body?.confirm !== true) throw createError({ statusCode: 400, statusMessage: 'Send confirm: true' })
  const m = /\/api\/memories\/([a-z0-9]{12})\/items\/([0-9a-f-]{36})/i.exec(String(body.address ?? ''))
  const albumNotFound = () => createError({ statusCode: 404, statusMessage: 'No such item' })
  if (!m || !GROUP_CODE.test(m[1]!)) throw albumNotFound()
  const g = await albumGroup(m[1]!)
  if (!g) throw albumNotFound()
  const item = await albumItem(g.id, m[2]!)
  await destroyMemory(item, { sysAdmin: user.id }, await memoryStorage())
  return { ok: true }
})
