import { sniffMemoryType } from '../../../../../../../shared/utils/memories'
import { memoryStorage } from '../../../../../../utils/memoryStore'
import { partnerItem, requirePhotoSet } from '../../../../../../utils/memoryPartner'

/** GET /api/partner/:slug/photo-sets/:line/items/:id — the photographer's own item (`?small=1` its small copy), through the server only, never cached (#587) */
export default defineEventHandler(async (event) => {
  const { access, groupId } = await requirePhotoSet(event)
  const item = await partnerItem(groupId, access.org.id, getRouterParam(event, 'id') ?? '')
  const small = getQuery(event).small === '1' && !!item.smallKey
  const bytes = await (await memoryStorage()).read(small ? item.smallKey! : item.objectKey)
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeaders(event, { 'content-type': small ? (sniffMemoryType(bytes) ?? 'image/jpeg') : item.type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'content-length': bytes.length })
  return bytes
})
