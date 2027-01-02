import type { Buffer } from 'node:buffer'
import type { H3Event } from 'h3'
import type { StorageProvider } from '~~/server/services/file/types'
import { format } from 'date-fns'
import { and, eq } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { file, user as userTable } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { createStorageProvider } from '~~/server/services/file/storage/factory'
import { generateRuntimeConfig } from '~~/server/utils/runtimeConfig'
import { ORG_FILE_TYPES, safeFileName, type OrgFileType } from '../../shared/utils/orgFiles'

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

/**
 * The store for organisation files (D165): Supabase Storage's private bucket
 * through its S3 endpoint on Railway; the local folder only in development
 * and CI. Read from the environment when called, not from the build's
 * runtimeConfig, so setting the Railway variables takes effect on restart
 * (learnings: "Env var changes in Railway did nothing"). Refuses rather than
 * writing a document to a disk that a deploy wipes.
 */
export async function orgFileStorage(): Promise<StorageProvider> {
  const storage = generateRuntimeConfig().fileManager.storage
  if (localStoreRefused(storage.provider, process.env)) {
    throw createError({ statusCode: 503, statusMessage: 'File storage isn\'t set up on this server yet (NUXT_APP_STORAGE)' })
  }
  return await createStorageProvider(storage)
}

/**
 * Keeps one document in an organisation's store, at org/<its id>/<month>/<new
 * id>, and gives the row that says so, for the caller to write. `undo` takes
 * the copy away again when it can't be. Who may add one, and that its type was
 * told by its bytes, is the caller's to check.
 */
export async function keepOrgFile(o: { organizationId: string, bytes: Buffer, type: OrgFileType, name: string, uploadedBy: string }) {
  const storage = await orgFileStorage()
  const id = uuidv7()
  const key = `org/${o.organizationId}/${format(new Date(), 'yyyy-MM')}/${id}.${ORG_FILE_TYPES[o.type]}`
  const { path } = await storage.upload(o.bytes, key, o.type)
  return {
    row: {
      id, organizationId: o.organizationId, originalName: safeFileName(o.name, o.type), fileName: key, mimeType: o.type,
      fileType: o.type.startsWith('image/') ? 'image' : 'application', size: o.bytes.length,
      path, url: null, storageProvider: storage.name, uploadedBy: o.uploadedBy, isActive: true
    },
    undo: async () => { await storage.delete(path).catch(() => {}) }
  }
}

/**
 * One file of this organisation, or 404 (another organisation's id is not
 * found). Archived files are found only for sys-admins, so the evidence
 * stays readable (D164).
 */
export async function orgFileById(organizationId: string, id: string, opts: { archived?: boolean } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'File not found' })
  const [row] = await getAdminDB().select().from(file)
    .where(and(eq(file.id, id), eq(file.organizationId, organizationId), opts.archived ? undefined : eq(file.isActive, true))).limit(1)
  // A destroyed file (#494, D190) has no name or stored copy left to open
  if (!row || row.path === '') throw createError({ statusCode: 404, statusMessage: 'File not found' })
  return row
}

/**
 * Guard for the sys-admin routes that list and destroy archived files
 * (#494, D190): a sys-admin (signed out 401, anyone else 403). Destroying
 * also needs two-step sign-in, read from the database so turning it off
 * takes effect at once, as for money (D61).
 */
export async function requireFileAdmin(event: H3Event, opts: { twoStep?: boolean } = {}) {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden', message: 'Admin access required' })
  if (opts.twoStep) {
    const [row] = await getAdminDB().select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, user.id)).limit(1)
    if (!row?.on) {
      throw createError({ statusCode: 403, statusMessage: 'Two-step sign-in required', message: 'Turn on two-step sign-in in Settings → Security before destroying files' })
    }
  }
  return user
}
