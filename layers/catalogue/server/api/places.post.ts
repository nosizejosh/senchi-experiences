import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../shared/app/utils/zod'
import { roadReaches } from '../../shared/utils/nearYou'
import { isPoint, PLACE_COMPANY_IDS } from '../../shared/utils/places'
import { placeService } from '../utils/placeService'

/**
 * POST /api/places — public by design (#1270, D467): the Near you sheet's one
 * way to the place service. 120 a minute from one address, as the public API.
 *
 * - `{ do: 'suggest', typed, near?, session? }`: places for what was typed.
 * - `{ do: 'locate', id, session? }`: the point of one that was chosen.
 * - `{ do: 'roads', from, to }`: minutes and km from a start to published
 *   products, named by slug: the places are the hosts' own pins, read here, so
 *   this can't be used to work out anyone else's roads at our cost.
 *
 * `told`: the company the page named to the guest (`PlacesNow.company`). Only
 * that one is asked; without it, or once another is chosen, our own list answers.
 *
 * A POST, so nothing typed and nobody's place is in an address, a log or a
 * cache on the way. Nothing of it is logged here either, and the answer holds
 * no key. The most a month can cost, and one address can use in a day, is R39.
 */
const point = z.object({ lat: z.number(), lng: z.number() }).strict().refine(p => isPoint(p.lat, p.lng))
const session = z.string().regex(/^[\w-]{8,64}$/).optional()
const told = z.enum(PLACE_COMPANY_IDS).nullish()
const body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('suggest'), typed: z.string().trim().min(1).max(80), near: point.nullish(), session, told }).strict(),
  z.object({ do: z.literal('locate'), id: z.string().regex(/^(?:builtin|osm|mapbox|google):[\w-]{1,622}$/), session, told }).strict(),
  z.object({ do: z.literal('roads'), from: point.refine(roadReaches), to: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/)).min(1).max(100), told }).strict()
])

export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  if (!allowRequest(`places:${clientIp(event)}`, 120, 60_000)) {
    setResponseHeader(event, 'Retry-After', 60)
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Send what was typed, a place\'s id, or a start and where to.' })
  const q = parsed.data
  const service = await placeService({ told: q.told ?? null, address: clientIp(event) })
  if (q.do === 'suggest') {
    const { by, answer } = await service.suggest(q.typed, q.near, q.session)
    return { by, places: answer }
  }
  if (q.do === 'locate') {
    const { by, answer } = await service.locate(q.id, q.session)
    if (!answer) throw createError({ statusCode: 404, statusMessage: 'I can\'t find that place now.' })
    return { by, place: answer }
  }
  const rows = await getAdminDB().select({ slug: product.slug, lat: product.lat, lng: product.lng }).from(product)
    .where(and(eq(product.status, 'published'), ne(product.inStay, 'only'), inArray(product.slug, q.to), isNotNull(product.lat), isNotNull(product.lng)))
  const { by, answer } = await service.roads(q.from, rows.map(r => ({ lat: r.lat!, lng: r.lng! })))
  return { by, roads: Object.fromEntries(rows.map((r, i) => [r.slug, answer[i]!])) }
})
