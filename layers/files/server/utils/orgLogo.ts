import { Buffer } from 'node:buffer'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { v7 as uuidv7 } from 'uuid'
import { organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { orgFileStorage } from './orgFiles'
import { sniffFileType } from '../../shared/utils/orgFiles'
import { ORG_LOGO_EDGE, ORG_LOGO_WORDS, orgLogoAddress, orgLogoKey } from '../../shared/utils/orgLogo'

/**
 * Organisation logos (#751): as with staff photos (D296), only a picture we
 * drew ourselves is kept or served. The bytes say what was sent (SVG isn't
 * taken), then it is decoded, turned upright, fitted into a square without
 * being cropped and written again as WebP, which leaves hidden data behind.
 */
export async function drawOrgLogo(bytes: Uint8Array): Promise<Buffer> {
  const gif = Buffer.from(bytes.subarray(0, 6)).toString('latin1')
  const type = gif === 'GIF87a' || gif === 'GIF89a' ? 'image/gif' : sniffFileType(bytes)
  if (!type?.startsWith('image/')) throw createError({ statusCode: 415, statusMessage: ORG_LOGO_WORDS.type })
  try {
    return await sharp(Buffer.from(bytes), { limitInputPixels: 50_000_000, failOn: 'error' })
      .rotate()
      .resize(ORG_LOGO_EDGE, ORG_LOGO_EDGE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer()
  }
  catch {
    throw createError({ statusCode: 422, statusMessage: ORG_LOGO_WORDS.broken })
  }
}

/** Stores the new copy, points the organisation at it, then deletes the one it replaces. One change at a time for an organisation */
export function setOrgLogo(orgId: string, logo: Buffer): Promise<string> {
  const next = (changing.get(orgId) ?? Promise.resolve()).catch(() => {}).then(() => swapOrgLogo(orgId, logo))
  changing.set(orgId, next)
  return next.finally(() => { if (changing.get(orgId) === next) changing.delete(orgId) })
}
const changing = new Map<string, Promise<unknown>>()

async function swapOrgLogo(orgId: string, logo: Buffer): Promise<string> {
  const db = getAdminDB()
  const storage = await orgFileStorage()
  const address = orgLogoAddress(orgId, uuidv7())
  const key = orgLogoKey(address)!
  const [row] = await db.select({ logo: organization.logo }).from(organization).where(eq(organization.id, orgId)).limit(1)
  await storage.upload(logo, key, 'image/webp')
  try {
    await db.update(organization).set({ logo: address }).where(eq(organization.id, orgId))
  }
  catch (err) {
    await storage.delete(key).catch(() => {})
    throw err
  }
  // Only this organisation's own copies are its to lose; a copy left behind is unreachable and logged
  const old = orgLogoKey(row?.logo)
  if (old?.startsWith(`org-logos/${orgId}/`)) {
    await storage.delete(old).catch(e => console.warn(`[org-logo] ${old} not deleted: ${String((e as Error)?.message ?? e).slice(0, 120)}`))
  }
  return address
}
