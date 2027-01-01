/**
 * Meta's webhook payload, read into the few things the site acts on (#43).
 * Pure and unit-tested. Someone who hides their number comes with Meta's id
 * for them (`from_user_id`) and no `from`; both are read (Meta's messages
 * webhook, updated 4 Nov 2026).
 */
export interface StatusNotice { kind: 'status', key: string, id: string, ref: string | null, status: string, code: number | null, title: string | null, at: string | null }
export interface MessageNotice {
  kind: 'message'
  key: string
  /** +233…, or Meta's id when the number is hidden */
  from: string
  /** Meta's id for them, when the message carries their number too (#1350) */
  userId?: string
  text: string | null
  /** A tapped button's payload */
  payload: string | null
  /** Anything that isn't words: voice, image, location… */
  media: string | null
  contextId: string | null
  /** What a tip may bring (#1110): where a shared location is, Meta's id for a photo and the words under it, the first phone number on a shared contact card. Its name isn't read */
  pin?: { lat: number, lng: number } | null
  photo?: string | null
  caption?: string | null
  cardPhone?: string | null
}
export type Notice = StatusNotice | MessageNotice

const str = (v: unknown) => typeof v === 'string' && v ? v : null
const list = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []
const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {}
/** The parts of a message that isn't words which a tip may need; nothing else reads them */
function readParts(type: string, m: Record<string, unknown>): Pick<MessageNotice, 'pin' | 'photo' | 'caption' | 'cardPhone'> {
  if (type === 'location') { const { latitude: lat, longitude: lng } = obj(m.location); return typeof lat === 'number' && typeof lng === 'number' ? { pin: { lat, lng } } : {} }
  if (type === 'image') { const i = obj(m.image); return /^[\w-]{1,100}$/.test(str(i.id) ?? '') ? { photo: str(i.id), caption: str(i.caption) } : {} }
  if (type === 'contacts') { const p = list(m.contacts).flatMap(c => list(c.phones)).map(x => str(x.phone)).find(x => x); return p ? { cardPhone: p } : {} }
  return {}
}

/** The changes for our own number; another number's on the same account are not ours to answer */
function ourChanges(payload: unknown, phoneNumberId: string): Record<string, unknown>[] {
  const p = obj(payload)
  if (p.object !== 'whatsapp_business_account') return []
  return list(p.entry).flatMap(entry => list(entry.changes))
    .filter(change => change.field === 'messages' && str(obj(obj(change.value).metadata).phone_number_id) === phoneNumberId)
    .map(change => obj(change.value))
}

const phoneOf = (v: unknown) => /^\d{8,15}$/.test(str(v) ?? '') ? `+${str(v)}` : null

/** A number and Meta's id for one person */
export interface IdPair { number: string, userId: string }

/** Wherever a notice carries both (#1350): the contacts beside a message or a delivery notice, and a message itself */
export function readIdPairs(payload: unknown, phoneNumberId: string): IdPair[] {
  const pairs = new Map<string, string>()
  for (const v of ourChanges(payload, phoneNumberId)) {
    const seen = [...list(v.contacts).map(c => [c.wa_id, c.user_id]), ...list(v.messages).map(m => [m.from, m.from_user_id])]
    for (const [phone, id] of seen) {
      const number = phoneOf(phone)
      const userId = str(id)
      if (number && userId && /^[A-Z]{2}\.[A-Za-z0-9.]{5,128}$/.test(userId)) pairs.set(userId, number)
    }
  }
  return [...pairs].map(([userId, number]) => ({ number, userId }))
}

export function readNotices(payload: unknown, phoneNumberId: string): Notice[] {
  const out: Notice[] = []
  for (const v of ourChanges(payload, phoneNumberId)) {
    for (const s of list(v.statuses)) {
      const id = str(s.id)
      const status = str(s.status)
      if (!id || !status || !['sent', 'delivered', 'read', 'failed'].includes(status)) continue
      const err = list(s.errors)[0]
      const at = Number(s.timestamp)
      out.push({ kind: 'status', key: `${id}:${status}`, id, ref: str(s.biz_opaque_callback_data), status, code: err ? Number(err.code) || null : null, title: err ? str(err.title) ?? str(err.message) : null, at: at > 0 ? new Date(at * 1000).toISOString() : null })
    }
    for (const m of list(v.messages)) {
      const id = str(m.id)
      const phone = phoneOf(m.from)
      const userId = str(m.from_user_id)
      const from = phone ?? userId
      const type = str(m.type)
      // A reaction, a deleted message or a changed number asks for no answer
      if (!id || !from || !type || ['reaction', 'system', 'revoke', 'edit'].includes(type)) continue
      const button = obj(m.button)
      const inter = obj(m.interactive)
      const picked = obj(inter.button_reply ?? inter.list_reply)
      const text = type === 'text' ? str(obj(m.text).body) : type === 'button' ? str(button.text) : type === 'interactive' ? str(picked.title) : null
      const payloadOf = type === 'button' ? str(button.payload) : type === 'interactive' ? str(picked.id) : null
      out.push({ kind: 'message', key: id, from, ...(phone && userId ? { userId } : {}), text, payload: payloadOf, media: ['text', 'button', 'interactive'].includes(type) ? null : type, contextId: str(obj(m.context).id), ...readParts(type, m) })
    }
  }
  return out
}

/** STOP and START, alone in a message, whatever the case */
export function stopWord(text: string | null | undefined): 'stop' | 'start' | null {
  const w = (text ?? '').trim().toLowerCase().replace(/[.!]+$/, '')
  return w === 'stop' || w === 'unsubscribe' ? 'stop' : w === 'start' ? 'start' : null
}

/** A chat and Meta's notices go this long after the last message, as the privacy notice says (D302). A fixed promise, and the longest the AI helper's record of a chat is kept, whatever its setting (#1398, D546) */
export const CHAT_KEEP_DAYS = 30

/** The site's own lines in a chat (D302): never the model's */
export const CHAT_LINES = {
  person: 'I\'ve passed this to a person. They\'ll answer you here.',
  off: 'Thanks for your message. A person will answer you here.',
  review: 'Thank you for telling us. A person reads every one, and will write back here if there\'s something to put right.',
  voice: 'I can\'t listen to voice notes yet. Please type your question.',
  media: 'I can only read typed messages. Please type your question.',
  tryAgain: 'Sorry, I couldn\'t answer that just now. Try asking again, or say "talk to a person".',
  stopped: 'Done: no more WhatsApp messages from us. Receipts and changes to a booking will come by text or email instead. Reply START to turn WhatsApp back on.',
  started: 'WhatsApp messages are back on.',
  partner: (url: string) => `Only a tap on Yes or No answers a booking here. Anything waiting for you is on your bookings page: ${url}\nI've passed your message to a person, who'll answer you here.`
} as const

/** "Talk to a person", said plainly: no model needed to hear it (D238) */
export const wantsPerson = (text: string) => /\b(talk|speak|chat)\s+(to|with)\s+(a|an|some)?\s*(real\s+)?(person|human|agent|someone|somebody)\b|^\s*(a\s+)?(real\s+)?(person|human|agent)\s*(please)?\s*[.!?]*$/i.test(text)

/** Free replies are allowed for 24 hours after the guest last wrote (Meta's rule) */
export const REPLY_HOURS = 24
export const canReply = (lastGuestAt: Date | string, now = new Date()) => now.getTime() - new Date(lastGuestAt).getTime() < REPLY_HOURS * 3_600_000
