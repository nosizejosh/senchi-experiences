import { and, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { contentItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { contentCopies, contentFileName } from '../../shared/utils/contentQueue'
import { CONTENT_QUEUE_RULES } from '../../shared/utils/contentQueueRules'
import { sourceOf } from './contentQueueApproval'
import { kitBytes } from './contentQueueKits'

/**
 * A partner's own launch kit, as it takes it from its portal (#1364, D513):
 * what a sys-admin approved for that very business, and only while it may be
 * used. Asked again on every read: the queue off, the kit taken out, what it
 * is about off sale or its photo taken down, and there is none. Only ever a
 * kit: a guest's photo is never a partner's. docs/code/94-content-queue.md
 */
async function kitOf(partnerId: string) {
  const rules = await rulesNow(CONTENT_QUEUE_RULES)
  if (rules.switch !== 'on') return null
  const [d] = await getAdminDB().select().from(contentItem).where(and(eq(contentItem.kind, 'kit'), eq(contentItem.partnerOrganizationId, partnerId), eq(contentItem.status, 'ready'))).limit(1)
  const s = d && await sourceOf(d, rules)
  return s && 'kit' in s && s.kit ? { d, s, kit: s.kit, name: contentFileName({ about: s.about, made: d.made, id: d.id }) } : null
}

export interface PartnerKit { about: string, message: string, link: string, picture: { src: string, alt: string, file: string } }
/** The words whole, as the team would copy them: that AI made the picture, where it did, and the link that counts bookings as theirs */
export async function partnerKit(partnerId: string): Promise<PartnerKit | null> {
  const k = await kitOf(partnerId)
  if (!k) return null
  const [message] = contentCopies('kit', k.d.words, k.d.made, k.s.links)
  return { about: k.kit.name, message: message!.text, link: k.s.links.whatsapp, picture: { src: k.kit.photo.src, alt: k.kit.photo.alt || k.kit.name, file: k.name } }
}

/** Its picture as a JPEG file, drawn again, with a name that says where AI was used. Null when there is no kit any more, or its file is gone */
export async function partnerKitPicture(partnerId: string, userId: string): Promise<{ name: string, bytes: Uint8Array } | null> {
  const k = await kitOf(partnerId)
  const stored = k && await kitBytes(k.kit.photo.id)
  if (!stored) return null
  const bytes = await sharp(stored).rotate().flatten({ background: '#ffffff' }).toColourspace('srgb').jpeg({ quality: 88 }).toBuffer()
  await trace({ action: 'content.downloaded', level: 'platform', userId, subject: { type: 'content_item', id: k.d.id }, facts: { kind: k.d.kind, photo: k.d.photoId, partner: partnerId } })
  return { name: k.name, bytes }
}
