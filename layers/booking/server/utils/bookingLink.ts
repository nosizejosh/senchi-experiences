import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const DAY_MS = 86_400_000

/**
 * The guest's key to their booking (TRD T4: no guest accounts). Submit
 * returns a signed, expiring token; the booking page, status polling and
 * checkout need it with the code. Signed with a key derived from the
 * Better-Auth secret, so nothing is stored and nothing new is configured.
 * Format: `<expiry seconds, base36>.<signature, base64url>`.
 */
function key(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Bookings are not configured' })
  return createHmac('sha256', secret).update('senchi-booking-link-v1').digest()
}

const sign = (bookingId: string, exp: string) => createHmac('sha256', key()).update(`booking:${bookingId}:${exp}`).digest('base64url')

/** Valid until the setting's days after the trip's date, and at least its fewest from now (60 and 14 by default, #664) */
export interface LinkKeep { linkDays: number, linkMinDays: number }
const linkEnds = (tripDate: string, keep: LinkKeep, now: number) => Math.max(Date.parse(`${tripDate}T23:59:59Z`) + keep.linkDays * DAY_MS, now + keep.linkMinDays * DAY_MS)

/** The day a link that pays counts from: the due day on credit, which can come long after the trip (#687, D289), else the trip's */
export const linkDay = (b: { onDate: string, creditDueOn?: string | null }) => b.creditDueOn && b.creditDueOn > b.onDate ? b.creditDueOn : b.onDate

export function bookingToken(bookingId: string, tripDate: string, keep: LinkKeep, now = Date.now()): string {
  const exp = Math.floor(linkEnds(tripDate, keep, now) / 1000).toString(36)
  return `${exp}.${sign(bookingId, exp)}`
}

export function checkBookingToken(bookingId: string, token: string | undefined | null, now = Date.now()): boolean {
  if (!token || token.length > 200) return false
  const [exp, sig] = token.split('.')
  if (!exp || !sig || !/^[0-9a-z]{1,12}$/.test(exp)) return false
  if (parseInt(exp, 36) * 1000 < now) return false
  const want = Buffer.from(sign(bookingId, exp))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}

/**
 * A token that only reads a booking's status through the public API (#119,
 * D85): what an agent keeps. Signed apart from the booking page's token, so
 * it can't open the booking page, pay or agree to the terms.
 */
const signStatus = (bookingId: string, exp: string) => createHmac('sha256', key()).update(`booking-status:${bookingId}:${exp}`).digest('base64url')

export function bookingStatusToken(bookingId: string, tripDate: string, keep: LinkKeep, now = Date.now()): string {
  const exp = Math.floor(linkEnds(tripDate, keep, now) / 1000).toString(36)
  return `${exp}.${signStatus(bookingId, exp)}`
}

export function checkBookingStatusToken(bookingId: string, token: string | undefined | null, now = Date.now()): boolean {
  if (!token || token.length > 200) return false
  const [exp, sig] = token.split('.')
  if (!exp || !sig || !/^[0-9a-z]{1,12}$/.test(exp)) return false
  if (parseInt(exp, 36) * 1000 < now) return false
  const want = Buffer.from(signStatus(bookingId, exp))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}

/** Stable sha256 of a request, so a reused idempotency key with a different trip is caught */
export function requestHash(value: unknown): string {
  const stable = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(stable)
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map(k => [k, stable((v as Record<string, unknown>)[k])]))
    return v
  }
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')
}
