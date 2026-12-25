import { Buffer } from 'node:buffer'
import { format } from 'date-fns'
import { count, eq } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { file, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isApplying } from '~~/server/utils/orgApplications'
import { APPLICANT_FILES_MAX } from '~~/layers/shared/shared/utils/orgApplication'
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
  // A business 82Brands hasn't approved keeps its licence and little else (#68): anyone may sign up
  const cap = await isApplying(org.id) ? APPLICANT_FILES_MAX : null
  const full = () => createError({ statusCode: 409, statusMessage: `You can keep ${cap} files until 82Brands approves your business` })
  const keptBy = async (tx: Pick<ReturnType<typeof getAdminDB>, 'select'>) => (await tx.select({ n: count() }).from(file).where(eq(file.organizationId, org.id)))[0]?.n ?? 0
  if (cap && await keptBy(getAdminDB()) >= cap) throw full()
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
    // Counted again under a lock on the organisation, so uploads side by side can't pass the cap
    [row] = await getAdminDB().transaction(async (tx) => {
      if (cap) {
        await tx.select({ id: organization.id }).from(organization).where(eq(organization.id, org.id)).for('update')
        if (await keptBy(tx) >= cap) throw full()
      }
      return await tx.insert(file).values({
      id, organizationId: org.id, originalName: name, fileName: key, mimeType: type,
      fileType: type.startsWith('image/') ? 'image' : 'application', size: part.data.length,
      path, url: null, storageProvider: storage.name, uploadedBy: user.id, isActive: true
      }).returning({ id: file.id, name: file.originalName, type: file.mimeType, size: file.size, createdAt: file.createdAt })
    })
  } catch (err) {
    // No row, no file: take the stored copy away again
    await storage.delete(path).catch(() => {})
    throw err
  }

  await logAuditEvent({
    userId: user.id, category: 'file', action: 'org_upload', targetType: 'file', targetId: id, status: 'success',
    // An applicant's address can be its own name, and its details go when it asks (#729): the id says which
    details: JSON.stringify({ org: cap ? org.id : org.slug, type, size: part.data.length })
  })
  return { file: row }
})
