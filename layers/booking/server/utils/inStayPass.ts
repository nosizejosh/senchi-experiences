import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'

/**
 * A phone's pass to order from one flat (#66, D284): signed, nothing stored.
 * It names the booking and works only with that flat's own QR code, until the
 * end of the day they leave, so a new code stops every pass with the old card.
 * It orders and pays for orders; it never opens or changes the booking.
 * Format: `<booking code>.<expiry seconds, base36>.<signature, base64url>`.
 */
function key(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Ordering isn\'t set up' })
  return createHmac('sha256', secret).update('senchi-in-stay-pass-v1').digest()
}
const sign = (unitCode: string, bookingId: string, exp: string) => createHmac('sha256', key()).update(`${unitCode}:${bookingId}:${exp}`).digest('base64url')

export function stayPass(unitCode: string, b: { id: string, code: string }, until: string): string {
  const exp = Math.floor(Date.parse(`${until}T23:59:59Z`) / 1000).toString(36)
  return `${b.code}.${exp}.${sign(unitCode, b.id, exp)}`
}

/** The booking code a pass names; it proves nothing until `checkStayPass()` */
export const passBooking = (pass: string) => /^([A-Z]{2,6}-[A-HJ-NP-Z2-9]{6})\.[0-9a-z]{1,12}\.[\w-]{40,50}$/.exec(pass)?.[1] ?? null

export function checkStayPass(unitCode: string, bookingId: string, pass: string, now = Date.now()): boolean {
  const [, exp, sig] = pass.split('.')
  if (!exp || !sig || parseInt(exp, 36) * 1000 < now) return false
  const want = Buffer.from(sign(unitCode, bookingId, exp))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
/** A new QR code: 12 characters with no 0, O, 1 or I, so it can be typed from the card */
export const newUnitCode = () => Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
