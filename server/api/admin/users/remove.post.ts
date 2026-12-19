import { z } from 'zod'
import { requireSysAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'
import { requireTwoStep } from '~~/layers/booking/server/utils/twoStep'
import { removeUserAccount, RemoveUserError } from '~~/server/utils/removeUser'

const body = z.object({ userId: z.string().trim().min(1).max(64), confirmEmail: z.string().trim().min(3).max(254) })

/**
 * POST /api/admin/users/remove — System → Users → Delete (#510, D213). A
 * sys-admin with two-step sign-in types the person's email; audited. Better-Auth's
 * own remove-user is refused (`server/utils/auth.ts`), so this is the only way.
 */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  await requireTwoStep(me.id, 'delete a person')
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the person and their email' })
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    return await removeUserAccount(me.id, b.data)
  }
  catch (err) {
    if (err instanceof RemoveUserError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: { reason: err.reason } })
    throw err
  }
})
