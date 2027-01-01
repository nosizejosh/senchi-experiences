import { createHash, createHmac } from 'node:crypto'
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'
import { gateAsk, organization, partnerProfile, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { sendToPhone, type WhatsAppOutcome } from '~~/server/utils/messageLog'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { gateAskMessage } from '../../shared/utils/gateMessages'
import { GATE_RULES } from '../../shared/utils/gateRules'
import { gateKey } from './gatePhoto'
import { gateRow, isMeetKind, type GateOf } from './gates'

/**
 * Ask them to pin it (#1307, D484): a link that lets whoever has it pin one
 * gate, with no sign-in, for some days. It reads and writes nothing else. Made
 * from the row's id and kept only as a hash; asking again stops the one
 * before. Sent to the partner's own number on file and no other (D485).
 */
const tokenOf = (id: string) => createHmac('sha256', gateKey('ask')).update(id).digest('base64url').slice(0, 32)
const hashOf = (token: string) => createHash('sha256').update(token).digest('base64url')
export const ASK_TOKEN = /^[\w-]{32}$/

interface Asked { /** Null when it went to the partner: it pins their own gate, which is theirs alone to do */ path: string | null, endsAt: string, /** Who it is for, and whether we have a number for them */ to: string, sent: { channel: 'whatsapp' | 'sms', outcome: WhatsAppOutcome } | null }

export async function askForGate(host: { id: string }, productId: string, by: { userId: string }, o: { send: boolean }): Promise<Asked> {
  const db = getAdminDB()
  const [p] = await db.select({ id: product.id, name: product.name, kind: product.kind, supplierId: product.supplierOrganizationId, supplier: organization.name, phone: partnerProfile.whatsappContact })
    .from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).leftJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id))
    .where(and(eq(product.id, productId), eq(product.organizationId, host.id))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  if (!isMeetKind(p.kind)) throw createError({ statusCode: 409, statusMessage: 'Guests don\'t go to this one, so it has no gate.' })
  const theirs = p.supplierId !== host.id
  if (o.send && !theirs) throw createError({ statusCode: 409, statusMessage: 'This is your own. Open the link on your phone at the gate.' })
  if (o.send && !p.phone) throw createError({ statusCode: 409, statusMessage: `${p.supplier} has no phone number here. Add it under Partners, or copy the link and send it yourself.` })
  // A partner's own gate is changed only by a link that went to the partner's number: one the host holds pins this product alone (D484). A product that meets somewhere of its own keeps doing so
  const own = !theirs || !o.send || !!(await gateRow({ kind: 'product', organizationId: host.id, productId }))
  const { askDays } = await rulesNow(GATE_RULES)
  const id = uuidv4()
  const endsAt = new Date(Date.now() + askDays * 86_400_000)
  await db.transaction(async (tx) => {
    // One link at a time for a product, and for a business's own gate whichever product it was asked from
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`gate-ask:${p.supplierId}`}))`)
    await tx.update(gateAsk).set({ stoppedAt: new Date() }).where(and(isNull(gateAsk.stoppedAt), or(eq(gateAsk.productId, productId), own ? undefined : eq(gateAsk.forBusiness, p.supplierId))))
    await tx.insert(gateAsk).values({ id, organizationId: host.id, productId, forBusiness: own ? null : p.supplierId, tokenHash: hashOf(tokenOf(id)), askedBy: by.userId, endsAt })
    await trace({ action: 'gate.asked', userId: by.userId, subject: { type: 'product', id: productId }, facts: { ask: id, of: own ? 'product' : 'business', sent: o.send } }, tx)
  })
  const path = `/pin/${tokenOf(id)}`
  const out = { path, endsAt: endsAt.toISOString(), to: p.supplier }
  if (!o.send) return { ...out, sent: null }
  const s = receiptSettings()
  const m = gateAskMessage({ brand: s.brand, business: p.supplier, product: p.name, base: s.base, path, days: askDays })
  return { ...out, path: own ? path : null, sent: await sendToPhone({ bookingId: null, code: '', audience: null, kind: 'gate_ask', subject: id }, p.phone, m.template, m.sms) }
}

export interface OpenAsk { id: string, of: Exclude<GateOf, { kind: 'guest' }>, productId: string, product: string, productSlug: string, business: string, place: { lat: number, lng: number } | null, town: string | null }
/** The gate a link lets its holder pin, or null: wrong, stopped, past its days, or for something that is gone */
export async function openAsk(token: string, now = new Date()): Promise<OpenAsk | null> {
  if (!ASK_TOKEN.test(token)) return null
  const [r] = await getAdminDB().select({ a: gateAsk, name: product.name, slug: product.slug, lat: product.lat, lng: product.lng, town: product.placeTown, business: organization.name, supplierId: product.supplierOrganizationId })
    .from(gateAsk).innerJoin(product, eq(product.id, gateAsk.productId)).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).where(eq(gateAsk.tokenHash, hashOf(token))).limit(1)
  // Run by somebody else since: the link was for whoever ran it then
  if (!r || r.a.stoppedAt || r.a.endsAt <= now || (r.a.forBusiness && r.a.forBusiness !== r.supplierId)) return null
  return {
    id: r.a.id, productId: r.a.productId, product: r.name, productSlug: r.slug, business: r.business, town: r.town, place: r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null,
    of: r.a.forBusiness ? { kind: 'business', organizationId: r.a.forBusiness } : { kind: 'product', organizationId: r.a.organizationId, productId: r.a.productId }
  }
}
export const askUsed = async (id: string) => { await getAdminDB().update(gateAsk).set({ usedAt: new Date() }).where(eq(gateAsk.id, id)) }
