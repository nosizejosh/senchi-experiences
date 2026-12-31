import { Buffer } from 'node:buffer'
import type { H3Event } from 'h3'
import sharp, { type OverlayOptions } from 'sharp'
import { readGuestPhoto } from '../../../files/server/utils/guestPhoto'
import { GATE_PHOTO_WIDTHS, hasRoad, type GateView } from '../../shared/utils/gate'
import { publicGateAt } from './gateAnswer'

/**
 * The link's preview (#1307, design D): the road beside the photo, 1200 by
 * 630, as JPEG, which every chat app reads. No words are drawn in it: the
 * server has no fonts to draw them with, and the link's title says them.
 */
const [W, H] = [1200, 630]
function road(place: GateView['place'], width: number): string {
  const [mark, from, to] = place === 'before' ? [330, 70, 250] : [30, 200, 500]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}" viewBox="0 0 600 ${H}" preserveAspectRatio="xMinYMid slice"><rect width="1200" height="${H}" fill="#f6e3cb"/><rect y="350" width="1200" height="176" fill="#dba47b"/><rect y="372" width="1200" height="132" fill="#67645f"/><path d="M0 438h1200" stroke="#fff" stroke-width="10" stroke-dasharray="52 44"/><g transform="translate(${mark} 96) scale(2.6)"><path d="M10 30l36-22 36 22v52H10z" fill="#0b7a78"/><path d="M38 82V54h16v28z" fill="#fff"/><path d="M0 82h92" stroke="#a8582f" stroke-width="6"/></g><path d="M${from} 438H${to}" stroke="#c8481a" stroke-width="30" stroke-linecap="round"/><path d="M${to - 42} 390l48 48-48 48" fill="none" stroke="#c8481a" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${from}" cy="438" r="34" fill="#c8481a" stroke="#fff" stroke-width="12"/></svg>`
}
/** The photo filling its half, kept on where the gate is */
async function cut(photo: Buffer, width: number, spot: { x: number, y: number } | null): Promise<Buffer> {
  const { data, info } = await sharp(photo).resize({ width, height: H, fit: 'outside' }).toBuffer({ resolveWithObject: true })
  const inside = (size: number, box: number, at: number) => Math.round(Math.min(Math.max(size * at / 100 - box / 2, 0), size - box))
  return await sharp(data).extract({ left: inside(info.width, width, spot?.x ?? 50), top: inside(info.height, H, spot?.y ?? 50), width, height: H }).toBuffer()
}
export async function drawGateCard(g: GateView, photo: Buffer | null): Promise<Buffer> {
  const both = hasRoad(g) && photo
  const left = both ? 600 : photo ? 0 : W
  const parts: OverlayOptions[] = []
  if (left) parts.push({ input: Buffer.from(road(g.place, left)), left: 0, top: 0 })
  if (photo) parts.push({ input: await cut(photo, W - left - (both ? 10 : 0), g.photo?.spot ?? null), left: left + (both ? 10 : 0), top: 0 })
  return await sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } }).composite(parts).jpeg({ quality: 78 }).toBuffer()
}

export async function answerGateCard(event: H3Event) {
  const found = await publicGateAt(event)
  if (found.state !== 'on') throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const id = /\/photo\/([0-9a-f-]{36})\//.exec(found.gate.photo?.large ?? '')?.[1]
  const photo = id ? await readGuestPhoto(id, GATE_PHOTO_WIDTHS[2]) : null
  setHeaders(event, { 'cache-control': 'public, max-age=3600', 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff' })
  return await drawGateCard(found.gate, photo ? Buffer.from(photo) : null)
}
