import { randomUUID } from 'node:crypto'
import { and, count, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm'
import { partnerProfile, tip, tipSpotter, whatsappChat, type WhatsAppEventData } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { contactHash, fetchWhatsAppPhoto, sendWhatsApp, type WhatsAppReply } from '~~/server/utils/whatsapp'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { trace } from '../../../activity/server/utils/trace'
import { drawFieldPhoto, storeFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import type { MessageNotice } from '../../../messaging/shared/utils/webhookNotice'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { isPin } from '../../shared/utils/scouts'
import { askWords, creditWords, howWords, isDone, kindTap, mineWords, nextAsk, phoneIn, readKindTap, readTipWords, type TipAsk } from '../../shared/utils/tips'
import { TIP_RULES } from '../../shared/utils/tipRules'
import { addTipEntry, atlasCategories } from './atlas'
import { queueCopies } from './photoCopies'
import type { FieldTx } from './prospects'
import { platformOrg } from './scoutAccess'
import { tipsOfSpotter } from './tips'

/**
 * A tip as it arrives by WhatsApp (#1110, D507). `takeTip()` runs as Meta's
 * notice is stored, and writes the tip itself: the notice kept for the job
 * says which tip and what to answer, never a number, a name or a place.
 * `answerTip()` is that job. Nothing here runs while tips are off, and no log
 * or event has a word anybody wrote.
 */
type About = Omit<Extract<WhatsAppEventData, { type: 'tip' }>, 'chatId'>
type Row = typeof tip.$inferSelect
const has = (t: Pick<Row, 'category' | 'lat' | 'photoId' | 'contactPhone'>) => ({ category: t.category, hasPin: t.lat != null, hasPhoto: !!t.photoId, hasPhone: !!t.contactPhone })
const asks = (asking: TipAsk | null) => ({ asking, askedAt: new Date() })
const say = (what: About['say'], tipId: string | null = null, more: Partial<About> = {}): About => ({ type: 'tip', tipId, say: what, first: false, photo: null, ...more })

/** Two numbers written or in a map's address: 6.20361, 0.08912 */
function pinIn(text: string | null) {
  const m = /(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/.exec(text ?? '')
  const pin = m ? { lat: Number(m[1]), lng: Number(m[2]) } : null
  return pin && isPin(pin) ? pin : null
}

/** What this message has to do with a tip, written down; null when it is for somebody else to answer */
export async function takeTip(n: MessageNotice): Promise<About | null> {
  const tap = readKindTap(n.payload)
  if (n.payload && !tap) return null
  const rules = await rulesNow(TIP_RULES)
  if (rules.tips !== 'on') return null
  const hash = contactHash(n.from)
  if (tap) return await chooseKind(hash, tap)
  const words = readTipWords(n.media === 'image' ? n.caption : n.text)
  if (words?.is === 'tip') return await startTip(n, hash, words, Number(rules.tipsADay))
  if (words?.is === 'how' || words?.is === 'mine') return say(words.is)
  if (words?.is === 'credit') {
    // Only somebody with a tip has anything to put a name on: from anyone else these are ordinary words
    const [s] = await getAdminDB().update(tipSpotter).set({ creditName: words.name }).where(eq(tipSpotter.contactHash, hash)).returning({ id: tipSpotter.id })
    return s ? say('credit') : null
  }
  return await addToTip(n, hash, Number(rules.askHours))
}

async function startTip(n: MessageNotice, hash: string, w: { name: string, phone: string | null }, most: number): Promise<About> {
  const org = await platformOrg()
  const [partner] = n.from.startsWith('+') ? await getAdminDB().select({ id: partnerProfile.organizationId }).from(partnerProfile).where(eq(partnerProfile.whatsappContact, n.from)).limit(1) : []
  return await getAdminDB().transaction(async (tx) => {
    // Tips before their spotter, as every other path takes them
    await theirs(tx, hash, isNotNull(tip.asking))
    const [who] = await tx.insert(tipSpotter).values({ organizationId: org.id, contact: n.from, contactHash: hash })
      .onConflictDoUpdate({ target: tipSpotter.contactHash, set: { contact: n.from, updatedAt: new Date() } }).returning({ id: tipSpotter.id })
    const [had] = await tx.select({ id: tip.id }).from(tip).where(eq(tip.messageKey, n.key)).limit(1)
    if (had) return say('ask', had.id, { first: true, photo: n.photo ?? null })
    const midnight = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)
    const [today] = await tx.select({ n: count() }).from(tip).where(and(eq(tip.spotterId, who!.id), gte(tip.receivedAt, midnight)))
    if (today!.n >= most) return say('too_many')
    // One asked about at a time: the one before is taken as it is
    await tx.update(tip).set({ asking: null }).where(and(eq(tip.spotterId, who!.id), isNotNull(tip.asking)))
    const [row] = await tx.insert(tip).values({ organizationId: org.id, spotterId: who!.id, messageKey: n.key, name: w.name, contactPhone: w.phone, partnerId: partner?.id ?? null, ...asks('kind') }).returning({ id: tip.id })
    await trace({ action: 'tip.received', level: 'platform', subject: { type: 'tip', id: row!.id }, facts: { person: who!.id, source: 'whatsapp' } }, tx)
    return say('ask', row!.id, { first: true, photo: n.photo ?? null })
  })
}

/** One of their own tips that has no answer yet, for as long as this takes */
async function theirs(tx: FieldTx, hash: string, which: ReturnType<typeof and>): Promise<Row | null> {
  const [row] = await tx.select({ t: tip }).from(tip).innerJoin(tipSpotter, eq(tipSpotter.id, tip.spotterId)).where(and(eq(tipSpotter.contactHash, hash), isNull(tip.verdict), which)).orderBy(sql`${tip.askedAt} desc nulls last, ${tip.receivedAt} desc`).limit(1).for('update', { of: tip })
  return row?.t ?? null
}

async function chooseKind(hash: string, tap: { tipId: string, key: string }): Promise<About> {
  const kinds = await atlasCategories()
  return await getAdminDB().transaction(async (tx) => {
    const t = await theirs(tx, hash, eq(tip.id, tap.tipId))
    // Answered since, or a list tapped from an old message: where their tips stand says it all
    if (!t || !kinds.some(k => k.key === tap.key && !k.retired)) return say('mine')
    // Once it is in the atlas the office says what it is
    const next = t.atlasEntryId ? t : { ...t, category: tap.key }
    await tx.update(tip).set({ category: next.category, ...asks(nextAsk(has(next), 'kind')) }).where(eq(tip.id, t.id))
    return say('ask', t.id)
  })
}

/** A pin, a photo, a phone number or DONE, while we are asking about a tip of theirs. A pin, a photo or a contact card it hasn't got is taken after the last question too, since they often send both; but not once anything else has been said in their chat, whose question it may answer */
async function addToTip(n: MessageNotice, hash: string, hours: number): Promise<About | null> {
  const phone = n.cardPhone ? normalisePhone(n.cardPhone) : n.text ? phoneIn(n.text) : null
  const pin = n.pin && isPin(n.pin) ? n.pin : pinIn(n.text)
  const done = !!n.text && isDone(n.text)
  if (!phone && !pin && !n.photo && !done) return null
  return await getAdminDB().transaction(async (tx) => {
    const t = await theirs(tx, hash, sql`${tip.askedAt} > now() - make_interval(hours => ${hours})`)
    if (!t) return null
    if (!t.asking) {
      if (!(n.pin && t.lat == null) && !(n.photo && !t.photoId) && !(n.cardPhone && !t.contactPhone)) return null
      const [chat] = await tx.select({ messages: whatsappChat.messages }).from(whatsappChat).where(eq(whatsappChat.contactHash, hash)).limit(1)
      if (Date.parse(chat?.messages.at(-1)?.at ?? '') > t.askedAt!.getTime()) return null
    }
    // Words with a number in them are a phone only when that is what we asked for, or all they wrote
    const theirPhone = phone && (n.cardPhone || t.asking === 'contact' || n.text!.replace(/[\s\d+().-]/g, '').length < 12) ? phone : null
    if (!theirPhone && !pin && !n.photo && !done) return null
    const next = { ...t, ...(pin ? { lat: pin.lat, lng: pin.lng } : {}), ...(theirPhone ? { contactPhone: theirPhone } : {}) }
    // Still no kind: that is asked again, whatever came first
    const asking = !t.asking ? null : nextAsk({ ...has(next), hasPhoto: !!t.photoId || !!n.photo }, done ? t.asking as TipAsk : pin || n.photo ? 'place' : theirPhone && t.asking === 'contact' ? 'contact' : 'kind')
    await tx.update(tip).set({ lat: next.lat, lng: next.lng, contactPhone: next.contactPhone, ...asks(asking) }).where(eq(tip.id, t.id))
    return say('ask', t.id, { photo: n.photo ?? null })
  })
}

/** Its photo, fetched from Meta, drawn again and kept privately. False when there is none to have */
async function keepPhoto(t: Row, mediaId: string): Promise<boolean> {
  const bytes = await fetchWhatsAppPhoto(mediaId)
  const drawn = bytes && await drawFieldPhoto(bytes).catch(() => null)
  if (!drawn) return false
  const id = randomUUID()
  // Its copy goes again by itself when nothing points at it: a server that stops here leaves none behind
  await queueCopies({ organizationId: t.organizationId, prospectId: t.id, ids: [id] }, getAdminDB(), 600)
  await storeFieldPhoto({ organizationId: t.organizationId, prospectId: t.id, id }, drawn)
  const [kept] = await getAdminDB().update(tip).set({ photoId: id }).where(and(eq(tip.id, t.id), isNull(tip.verdict))).returning({ id: tip.id })
  if (kept && t.photoId) await queueCopies({ organizationId: t.organizationId, prospectId: t.id, ids: [t.photoId] }, getAdminDB())
  return true
}

/** Its entry in the atlas, heard of and no more, as soon as we know what it is */
export async function enterTip(tx: FieldTx, t: Row): Promise<string | null> {
  if (t.atlasEntryId || !t.category) return t.atlasEntryId
  const id = await addTipEntry(tx, t.organizationId, { name: t.name, category: t.category })
  await tx.update(tip).set({ atlasEntryId: id }).where(eq(tip.id, t.id))
  return id
}

/** The job for a notice about a tip: its photo, its entry, and one answer in the chat */
export async function answerTip(d: Extract<WhatsAppEventData, { type: 'tip' }>): Promise<string> {
  const db = getAdminDB()
  const [chat] = await db.select({ contact: whatsappChat.contact, hash: whatsappChat.contactHash }).from(whatsappChat).where(eq(whatsappChat.id, d.chatId)).limit(1)
  if (!chat) return 'chat gone'
  const reply = async (r: WhatsAppReply) => { const out = await sendWhatsApp(chat.contact, r, 'Tip reply'); return `tip: ${d.say}, ${out.status}` }
  const text = (words: string) => reply({ type: 'text', text: words })
  if (d.say === 'how') return await text(howWords(await rulesNow(TIP_RULES)))
  if (d.say === 'too_many') return await text('That\'s a lot of tips for one day, thank you. Send the next one tomorrow.')
  if (d.say === 'mine' || d.say === 'credit') {
    const s = await tipsOfSpotter(chat.hash)
    return await text(d.say === 'mine' ? mineWords(s?.tips ?? [], s?.creditName ?? null, s?.cards) : creditWords(s?.creditName ?? null))
  }
  const [t] = await db.select().from(tip).where(eq(tip.id, d.tipId!)).limit(1)
  if (!t) return 'tip gone'
  if (t.verdict) return 'answered already'
  if (d.photo && !await keepPhoto(t, d.photo)) {
    if (t.lat == null) await db.update(tip).set(asks('place')).where(and(eq(tip.id, t.id), isNull(tip.verdict)))
    return await text('That photo didn\'t come through. Send it again, or share the location.')
  }
  const now = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(tip).where(eq(tip.id, t.id)).for('update').limit(1)
    if (row && !row.verdict) await enterTip(tx, row)
    return row!
  })
  const days = (await ruleLimits('R24')).days
  const asking = now.asking as TipAsk | null
  const words = askWords(asking, now.name, days == null ? null : Number(days), d.first)
  if (asking !== 'kind') return await text(words)
  // Meta takes ten rows at most
  const kinds = (await atlasCategories()).filter(k => !k.retired).slice(0, 10)
  return await reply({ type: 'list', text: words, button: 'Choose', rows: kinds.map(k => ({ id: kindTap(now.id, k.key), title: k.name })) })
}
