import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { user as userTable } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'

/**
 * Signed-in system admin only (D17). Used by the payment test endpoints until
 * slice 3, when guest checkout is started from a booking whose amount the
 * server computes (D23).
 */
export async function requireSysAdmin(event: H3Event) {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Admin access required' })
  }
  return user
}

/**
 * A sys-admin with two-step sign-in turned on (#48, D61), for every route that
 * moves money: checkout, refunds, payouts and their OTPs. Read from the
 * database, not the session, so turning it off takes effect at once.
 */
export async function requireMoneyAdmin(event: H3Event) {
  const user = await requireSysAdmin(event)
  const [row] = await getAdminDB().select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, user.id)).limit(1)
  if (!row?.on) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Two-step sign-in required',
      message: 'Turn on two-step sign-in in Settings → Security before moving money'
    })
  }
  return user
}
