import { requireSysAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'
import { contentDispositionName } from '~~/layers/files/shared/utils/orgFiles'
import { orgFileById, orgFileStorage } from '~~/layers/files/server/utils/orgFiles'
import { trace } from '~~/layers/activity/server/utils/trace'

/** GET /api/admin/vehicles/papers/:paperId/file — read a car's paper (#1118). Sys-admins; written down, as every opened document is */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const { organizationId, fileId } = await carPaperFile(routeId(event, 'paperId'))
  const row = await orgFileById(organizationId, fileId, { archived: true })
  const bytes = await (await orgFileStorage()).read(row.path)
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'The file is missing from the store' })
  await trace({ action: 'file.opened', userId: user.id, subject: { type: 'file', id: row.id } })
  setHeaders(event, {
    'content-type': row.mimeType,
    'content-length': bytes.length,
    'content-disposition': `inline; filename*=UTF-8''${contentDispositionName(row.originalName)}`,
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store'
  })
  return bytes
})
