import { createHmac, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { inArray, sql } from 'drizzle-orm'
import { fromDrizzle } from 'pg-boss'
import { gate } from '~~/server/database/schema'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { getAdminDB } from '~~/server/utils/db-admin'
import { destroyGuestPhoto, drawGuestPhoto, storeGuestPhoto } from '../../../files/server/utils/guestPhoto'
import { GATE_PHOTO_WIDTHS } from '../../shared/utils/gate'

/**
 * A gate's photo (#1307, D484), through the files layer: drawn again by us at
 * three widths and kept in the private store, so nothing hidden in what a
 * phone sent, the place included, is ever kept or served.
 */
export const GATE_PHOTO_MAX_BYTES = 10 * 1024 * 1024
export const GATE_PHOTO_WORDS = {
  none: 'Take one photo of the gate.',
  size: 'That photo is over 10 MB. Take it again.',
  type: 'That isn\'t a photo I can read. Take it again.',
  broken: 'That photo didn\'t open. Take it again.',
  small: 'That photo is too small to see the gate in. Take it again.'
} as const

/** Drawn and stored before its row is written, so a slow store holds no lock. If the row never comes, the copy goes in ten minutes */
export async function keepGatePhoto(id: string, bytes: Uint8Array) {
  const drawn = await drawGuestPhoto(bytes, GATE_PHOTO_WIDTHS, 400, GATE_PHOTO_WORDS)
  await dropGatePhotos([id], getAdminDB(), 600)
  await storeGuestPhoto(id, drawn)
}

export const GATE_COPIES_QUEUE = 'gates.photo-copies'
/** Asked for in the transaction that takes the row away; done by a job, and asked again for about two days when the store refuses */
export async function dropGatePhotos(ids: string[], tx: Parameters<typeof fromDrizzle>[0], after = 0) {
  if (ids.length) await (await usePgBoss()).send(GATE_COPIES_QUEUE, { ids }, { db: fromDrizzle(tx, sql), startAfter: after, retryLimit: 14, retryDelay: 10, retryBackoff: true })
}
export async function dropGateCopies({ ids }: { ids: string[] }) {
  const kept = new Set((await getAdminDB().select({ id: gate.photoId }).from(gate).where(inArray(gate.photoId, ids))).map(x => x.id))
  for (const id of ids) if (!kept.has(id)) await destroyGuestPhoto(id, GATE_PHOTO_WIDTHS)
}

/* ---------- who may see one ---------- */

export function gateKey(purpose: string): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Gates are not configured' })
  return createHmac('sha256', secret).update(`senchi-gate-${purpose}-v1`).digest()
}
export const sameText = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}
const seal = (id: string, exp: string) => createHmac('sha256', gateKey('photo')).update(`${id}:${exp}`).digest('base64url').slice(0, 22)
/** Its address: plain while the gate is public; sealed for somebody whose page has already been checked, to the end of the day after next, so it stays the same all day */
export function gatePhotoAddress(id: string, width: number, open: boolean, now = Date.now()): string {
  const at = `/api/gates/photo/${id}/${width}.webp`
  if (open) return at
  const exp = ((Math.floor(now / 86_400_000) + 3) * 86_400).toString(36)
  return `${at}?s=${exp}.${seal(id, exp)}`
}
export function gatePhotoSealed(id: string, s: unknown, now = Date.now()): boolean {
  const m = /^([0-9a-z]{1,10})\.([\w-]{22})$/.exec(typeof s === 'string' ? s : '')
  return !!m && parseInt(m[1]!, 36) * 1000 > now && sameText(m[2]!, seal(id, m[1]!))
}
