import { eq } from 'drizzle-orm'
import { user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/** Two-step sign-in, read from the database so turning it off takes effect at once (D61): every money route asks for it */
export async function requireTwoStep(userId: string, what: string) {
  const [row] = await getAdminDB().select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, userId)).limit(1)
  if (!row?.on) throw createError({ statusCode: 403, statusMessage: 'Two-step sign-in required', message: `Turn on two-step sign-in in Settings → Security before you ${what}` })
}
