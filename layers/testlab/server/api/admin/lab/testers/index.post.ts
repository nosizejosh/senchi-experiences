import { randomBytes } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { tester, user as userTable } from '~~/server/database/schema'
import { useServerAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'

/**
 * POST /api/admin/lab/testers — sys-admins only (#279, D64). Adds a tester:
 * links an existing account by email, or creates one with a random password
 * the tester replaces through "Forgot password" (which also proves the
 * address). Sys-admins can't be testers: they review the reports.
 */
const body = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().trim().toLowerCase()
}).strict()

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a name and an email address' })
  const { name, email } = parsed.data
  const db = getAdminDB()

  let [account] = await db.select({ id: userTable.id, role: userTable.role }).from(userTable).where(eq(sql`lower(${userTable.email})`, email)).limit(1)
  const existing = !!account
  if (account) {
    if (isSystemAdmin(account.role)) throw createError({ statusCode: 409, statusMessage: 'Sys-admins review reports, so they can\'t be testers' })
    const [already] = await db.select({ id: tester.id }).from(tester).where(eq(tester.userId, account.id)).limit(1)
    if (already) throw createError({ statusCode: 409, statusMessage: 'Already a tester' })
  }
  else {
    // A sys-admin creating a user is allowed by the invitation rule (D24)
    await useServerAuth().api.createUser({
      body: { email, name, password: randomBytes(24).toString('base64url') },
      headers: event.headers
    })
    ;[account] = await db.update(userTable).set({ emailVerified: true }).where(eq(sql`lower(${userTable.email})`, email)).returning({ id: userTable.id, role: userTable.role })
    if (!account) throw createError({ statusCode: 500, statusMessage: 'Could not create the account' })
  }

  const [row] = await db.insert(tester).values({ userId: account.id, createdBy: admin.id }).returning({ id: tester.id })
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.tester.add', targetType: 'tester', targetId: row!.id, status: 'success', details: JSON.stringify({ existingAccount: existing }) })
  setResponseStatus(event, 201)
  return { id: row!.id, existingAccount: existing }
})
