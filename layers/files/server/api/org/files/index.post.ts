import { Buffer } from 'node:buffer'
import { format } from 'date-fns'
import { v7 as uuidv7 } from 'uuid'
import { file } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { UploadRateLimiter } from '~~/server/services/file/rateLimiter'
import { generateRuntimeConfig } from '~~/server/utils/runtimeConfig'

/**
 * POST /api/org/files?slug= — add one file to the organisation's store
 * (#267, D164). Multipart, one file. Only PDF, JPEG, PNG and WebP, told by
 * the bytes (the name and the browser's type are ignored), up to 10 MB.
 * Kept at org/<organisation id>/<month>/<new id>.<ext> in the private store.
 * The audit log keeps the size and type, never the name (it can hold a person's name).
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireOrgFiles(event)
  // Refuse a big body before reading it into memory (the form adds a little around the file)
  if (Number(getHeader(event, 'content-length') ?? 0) > ORG_FILE_MAX_BYTES + 64 * 1024) throw createError({ statusCode: 413, statusMessage: 'That file is over 10 MB' })
  const parts = (await readMultipartFormData(event)) ?? []
  const files = parts.filter(p => p.filename && p.data?.length)
  if (files.length !== 1) throw createError({ statusCode: 400, statusMessage: 'Choose one file' })
  const part = files[0]!
  if (part.data.length > ORG_FILE_MAX_BYTES) throw createError({ statusCode: 413, statusMessage: 'That file is over 10 MB' })
  const type = sniffFileType(part.data)
  if (!type) throw createError({ statusCode: 415, statusMessage: 'Only PDFs and photos (JPEG, PNG, WebP) can be kept here' })

  const { uploadRateLimit } = generateRuntimeConfig().fileManager
  if (uploadRateLimit) {
    const limiter = new UploadRateLimiter(uploadRateLimit.windowSizeMinutes, uploadRateLimit.maxUploadsPerWindow)
    if (!(await limiter.checkAndIncrement(user.id)).allowed) throw createError({ statusCode: 429, statusMessage: 'Too many uploads; try again in a minute' })
  }

  const storage = await orgFileStorage()
  const id = uuidv7()
  const key = `org/${org.id}/${format(new Date(), 'yyyy-MM')}/${id}.${ORG_FILE_TYPES[type]}`
  const { path } = await storage.upload(Buffer.from(part.data), key, type)
  const name = safeFileName(part.filename ?? '', type)
  let row
  try {
    [row] = await getAdminDB().insert(file).values({
      id, organizationId: org.id, originalName: name, fileName: key, mimeType: type,
      fileType: type.startsWith('image/') ? 'image' : 'application', size: part.data.length,
      path, url: null, storageProvider: storage.name, uploadedBy: user.id, isActive: true
    }).returning({ id: file.id, name: file.originalName, type: file.mimeType, size: file.size, createdAt: file.createdAt })
  } catch (err) {
    // No row, no file: take the stored copy away again
    await storage.delete(path).catch(() => {})
    throw err
  }

  await logAuditEvent({
    userId: user.id, category: 'file', action: 'org_upload', targetType: 'file', targetId: id, status: 'success',
    details: JSON.stringify({ org: org.slug, type, size: part.data.length })
  })
  return { file: row }
})
