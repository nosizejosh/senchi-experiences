import type { H3Event } from 'h3'
import { getAuthSession } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'

/**
 * Guests see published products only. A sys-admin may add ?preview=1 to see
 * a draft, with a banner (#26), to check a page before publishing it.
 */
export async function canPreviewDrafts(event: H3Event): Promise<boolean> {
  if (getQuery(event).preview !== '1') return false
  const session = await getAuthSession(event).catch(() => null)
  return !!session?.user && isSystemAdmin(session.user.role)
}

export const PUBLIC_SLUG = /^[a-z0-9-]{2,60}$/
