import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { tester, user as userTable } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'

/** The caller's tester row and whether two-step sign-in is on, or null */
export async function findTester(userId: string) {
  const [row] = await getAdminDB()
    .select({ tester, twoFactor: userTable.twoFactorEnabled })
    .from(tester)
    .innerJoin(userTable, eq(userTable.id, tester.userId))
    .where(eq(tester.userId, userId))
    .limit(1)
  return row ? { ...row.tester, twoFactor: !!row.twoFactor } : null
}

/**
 * A signed-in tester (D64, #279). 404 for anyone without a tester row, so the
 * Test Lab doesn't show it exists; 403 when paused or ended, or when two-step
 * sign-in is off (`twoFactor: false` lets /api/lab/me answer so the page can
 * say what to do).
 */
export async function requireTester(event: H3Event, opts: { active?: boolean, twoFactor?: boolean } = {}) {
  const { active = true, twoFactor = true } = opts
  const user = await requireAuth(event)
  const row = await findTester(user.id)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (active && row.status !== 'active') {
    throw createError({ statusCode: 403, statusMessage: 'Test Lab paused', message: 'Your Test Lab access is paused. Ask 82Brands.' })
  }
  if (twoFactor && !row.twoFactor) {
    throw createError({ statusCode: 403, statusMessage: 'Two-step sign-in required', message: 'Turn on two-step sign-in before using the Test Lab' })
  }
  return { user, tester: row }
}
