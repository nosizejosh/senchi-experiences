import { eq } from 'drizzle-orm'
import { organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { archivedFiles } from '../../../utils/destroyFile'
import { requireFileAdmin } from '../../../utils/orgFiles'

/**
 * GET /api/admin/files/archived?slug= — an organisation's archived files and
 * what still points at each (#494, D190). Sys-admins only. Names are shown
 * so the right file is destroyed; nothing opens here.
 */
export default defineEventHandler(async (event) => {
  await requireFileAdmin(event)
  const slug = String(getQuery(event).slug ?? '')
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) throw createError({ statusCode: 400, statusMessage: 'Which organisation? Add ?slug=' })
  const [org] = await getAdminDB().select({ id: organization.id, name: organization.name }).from(organization).where(eq(organization.slug, slug)).limit(1)
  if (!org) throw createError({ statusCode: 404, statusMessage: 'No organisation has that address' })
  setHeader(event, 'cache-control', 'private, no-store')
  return { organization: org.name, ...await archivedFiles(org.id) }
})
