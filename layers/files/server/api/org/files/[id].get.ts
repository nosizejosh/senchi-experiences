import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'

/**
 * GET /api/org/files/:id?slug= — open one of the organisation's files
 * (#267, D165). The store is private; the bytes come through here after the
 * same access check as the list. Shown in the browser (PDF or photo) with
 * the type it was recognised as and nosniff; never cached.
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireOrgFiles(event)
  // A sys-admin can still open an archived file (D164: the evidence is kept)
  const row = await orgFileById(org.id, getRouterParam(event, 'id') ?? '', { archived: isSystemAdmin(user.role) })
  const bytes = await (await orgFileStorage()).read(row.path)
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'The file is missing from the store' })
  setHeaders(event, {
    'content-type': row.mimeType,
    'content-length': String(bytes.length),
    'content-disposition': `inline; filename*=UTF-8''${contentDispositionName(row.originalName)}`,
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store'
  })
  return bytes
})
