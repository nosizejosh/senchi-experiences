import type { H3Event } from 'h3'
import type { StorageProvider } from '~~/server/services/file/types'
import { and, eq } from 'drizzle-orm'
import { file } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { createStorageProvider } from '~~/server/services/file/storage/factory'
import { useFileManagerConfig } from '~~/server/services/file/fileService'

/**
 * Guard for /api/org/files (#267, D164). The organisation comes from
 * `?slug=` and membership of that organisation is checked; owners, admins
 * and sys-admins pass, members are refused (documents can hold personal
 * details). Signed out → 401, another organisation → 403.
 */
export async function requireOrgFiles(event: H3Event) {
  const slug = String(getQuery(event).slug ?? '')
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) throw createError({ statusCode: 400, statusMessage: 'Which organisation? Add ?slug=' })
  const access = await requireOrgAccess(event, slug)
  if (!canUseOrgFiles(access.role, isSystemAdmin(access.user.role))) {
    throw createError({ statusCode: 403, statusMessage: 'Only owners and admins can use the organisation\'s files' })
  }
  setHeader(event, 'cache-control', 'private, no-store')
  return access
}

/** Running on Railway (staging or production), where the local disk is lost on every deploy */
export const onRailway = () => !!(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID)

/**
 * The store for organisation files (D165): Supabase Storage's private bucket
 * through its S3 endpoint on Railway; the local folder only in development
 * and CI. Refuses rather than writing a document to a disk that a deploy wipes.
 */
export async function orgFileStorage(): Promise<StorageProvider> {
  const config = useFileManagerConfig()
  if (config.storage.provider === 'local' && onRailway()) {
    throw createError({ statusCode: 503, statusMessage: 'File storage isn\'t set up on this server yet (NUXT_APP_STORAGE)' })
  }
  return await createStorageProvider(config.storage)
}

/** One active file of this organisation, or 404 (another organisation's id is not found) */
export async function orgFileById(organizationId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'File not found' })
  const [row] = await getAdminDB().select().from(file)
    .where(and(eq(file.id, id), eq(file.organizationId, organizationId), eq(file.isActive, true))).limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'File not found' })
  return row
}
