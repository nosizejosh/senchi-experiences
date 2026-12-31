import { eq } from 'drizzle-orm'
import { organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { z } from '../../../../../shared/app/utils/zod'
import { isApplying } from '~~/server/utils/orgApplications'
import { DestroyError, destroyOrgFile } from '../../../utils/destroyFile'
import { orgFileStorage, requireFileAdmin } from '../../../utils/orgFiles'

const body = z.object({
  slug: z.string().regex(/^[a-z0-9-]{1,64}$/),
  id: z.string().uuid(),
  /** The name the page showed; 409 if it is not the file's name now */
  expectName: z.string().min(1).max(300)
})

/**
 * POST /api/admin/files/destroy — destroy an archived organisation file for
 * good (#494, D190): delete the stored copy and blank the row's name. A
 * one-way door (D88): a sys-admin with two-step sign-in, only an archived
 * file, refused while anything still points at it. Audited without the name.
 */
export default defineEventHandler(async (event) => {
  const user = await requireFileAdmin(event, { twoStep: true })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the organisation, the file and the name you were shown' })
  setHeader(event, 'cache-control', 'private, no-store')
  const [org] = await getAdminDB().select({ id: organization.id, slug: organization.slug }).from(organization).where(eq(organization.slug, b.data.slug)).limit(1)
  if (!org) throw createError({ statusCode: 404, statusMessage: 'No organisation has that address' })
  try {
    return await destroyOrgFile({ organizationId: org.id, organizationSlug: await isApplying(org.id) ? org.id : org.slug, id: b.data.id, expectName: b.data.expectName, by: user.id, storage: await orgFileStorage() })
  }
  catch (err) {
    if (err instanceof DestroyError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
