import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import { file, partnerCheck, partnerProfile, partnership, product, vehiclePaper } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { CHECK_KINDS, type CheckKind } from '../../../catalogue/shared/utils/trust'
import { isDestroyed } from '../../shared/utils/destroyFile'

/**
 * Destroy an organisation file for good (#494, D190). A one-way door (D88):
 * the stored copy is deleted and the row's name, link and path are blanked.
 * Only an archived file, never one still pointed at, and only when the name
 * the person was shown is the name it has now.
 */
export class DestroyError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) {
    super(message)
  }
}

/** What still points at a file of this organisation, in words (empty = nothing does) */
export async function fileUses(fileId: string): Promise<string[]> {
  const db = getAdminDB()
  const uses: string[] = []
  // A check kept for a partner (#136, D166). Archived checks keep their pointer: the file then shows as destroyed
  const checks = await db.select({ kind: partnerCheck.kind }).from(partnerCheck)
    .where(and(eq(partnerCheck.fileId, fileId), isNull(partnerCheck.archivedAt)))
  for (const c of checks) uses.push(`a current partner check (${CHECK_KINDS[c.kind as CheckKind]?.label ?? c.kind})`)
  const profiles = await db.select({ licence: partnerProfile.licenceFileId, insurance: partnerProfile.insuranceFileId, safety: partnerProfile.safetyFileIds })
    .from(partnerProfile)
    .where(sql`${partnerProfile.licenceFileId} = ${fileId} or ${partnerProfile.insuranceFileId} = ${fileId} or ${partnerProfile.safetyFileIds} @> ${JSON.stringify([fileId])}::jsonb`)
  for (const p of profiles) {
    if (p.licence === fileId) uses.push('a partner\'s licence')
    if (p.insurance === fileId) uses.push('a partner\'s insurance')
    if (p.safety.includes(fileId)) uses.push('a partner\'s safety document')
  }
  // A car's insurance or roadworthy certificate (#1118); one taken off keeps its pointer, as a check does
  if ((await db.select({ id: vehiclePaper.id }).from(vehiclePaper).where(and(eq(vehiclePaper.fileId, fileId), isNull(vehiclePaper.archivedAt))).limit(1)).length) uses.push('a car\'s paper')
  const agreements = await db.select({ id: partnership.id }).from(partnership).where(eq(partnership.agreementFileId, fileId))
  if (agreements.length) uses.push('a signed agreement')
  const photos = await db.select({ id: product.id }).from(product).where(sql`${product.photoFileIds} @> ${JSON.stringify([fileId])}::jsonb`)
  if (photos.length) uses.push(`${photos.length === 1 ? 'a product\'s' : `${photos.length} products'`} photo`)
  return [...new Set(uses)]
}

/** The archived files of an organisation for the System page, newest first; destroyed ones counted, not listed */
export async function archivedFiles(organizationId: string) {
  const db = getAdminDB()
  const rows = await db.select({ id: file.id, name: file.originalName, type: file.mimeType, size: file.size, path: file.path, archivedAt: file.updatedAt })
    .from(file).where(and(eq(file.organizationId, organizationId), eq(file.isActive, false), ne(file.path, '')))
    .orderBy(sql`${file.updatedAt} desc`).limit(200)
  const [{ n: destroyed } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(file)
    .where(and(eq(file.organizationId, organizationId), eq(file.isActive, false), eq(file.path, '')))
  const files = []
  for (const r of rows) files.push({ id: r.id, name: r.name, type: r.type, size: r.size, archivedAt: r.archivedAt, uses: await fileUses(r.id) })
  return { files, destroyed }
}

export async function destroyOrgFile(args: {
  organizationId: string
  organizationSlug: string
  id: string
  expectName: string
  by: string
  storage: { delete: (path: string) => Promise<void> }
}) {
  const db = getAdminDB()
  const [row] = await db.select().from(file).where(and(eq(file.id, args.id), eq(file.organizationId, args.organizationId))).limit(1)
  if (!row) throw new DestroyError(404, 'File not found')
  if (isDestroyed(row)) throw new DestroyError(409, 'That file is already destroyed')
  if (row.isActive) throw new DestroyError(409, 'Archive the file first: only an archived file can be destroyed')
  if (row.originalName !== args.expectName) throw new DestroyError(409, 'The file\'s name is not what you were shown. Look again.')
  const uses = await fileUses(row.id)
  if (uses.length) throw new DestroyError(409, `Still in use: ${uses.join('; ')}. Archive or replace that first.`, { uses })
  // The stored copy first: if the row's update then fails, the file is gone and the same request, repeated, finishes the job
  await args.storage.delete(row.path)
  await db.update(file).set({ originalName: '', fileName: '', path: '', url: null, isActive: false, updatedAt: new Date() }).where(eq(file.id, row.id))
  // No name in the audit: a name can itself be personal
  await trace({
    action: 'org_destroy',
    userId: args.by,
    subject: { type: 'file', id: row.id },
    facts: { org: args.organizationSlug, type: row.mimeType, size: row.size }
  })
  return { ok: true, id: row.id }
}
