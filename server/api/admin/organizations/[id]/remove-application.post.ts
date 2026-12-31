import { z } from 'zod'
import { requireSysAdmin } from '../../../../../layers/payments/server/utils/requireSysAdmin'
import { requireTwoStep } from '../../../../../layers/booking/server/utils/twoStep'
import { orgFileStorage } from '../../../../../layers/files/server/utils/orgFiles'
import { removeApplicant, RemoveApplicantError } from '../../../../utils/removeApplicant'

const body = z.object({ confirmSlug: z.string().trim().min(1).max(64) })

/**
 * POST /api/admin/organizations/:id/remove-application — removes a business
 * that applied and wasn't taken on, when it asks us to (#729, D330): its
 * application, files, the business and its accounts; and a paused tour
 * organiser with nobody on a trip of theirs still to come (#1071, D459). A one-way door (D88): a
 * sys-admin with two-step sign-in types its web address. Audited by id only.
 */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  await requireTwoStep(me.id, 'remove someone\'s details')
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Type the business\'s web address to confirm.' })
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return await removeApplicant(me.id, id, b.data, orgFileStorage)
  }
  catch (err) {
    if (err instanceof RemoveApplicantError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: { reason: err.reason } })
    throw err
  }
})
