import { createHmac, timingSafeEqual } from 'node:crypto'
import { allowRequest } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { nearlySame, PLACE_TERMS, pointKey, roughly, tidyTyped, type FoundPlace, type MapPoint, type PlaceCompanyId, type PlaceProviderId, type PlacesNow, type PlaceSuggestion, type RoadTime } from '../../shared/utils/places'
import { PLACE_RULES } from '../../shared/utils/placeRules'
import { ROAD_RULES } from '../../shared/utils/plannerRules'
import { builtinPlaces } from '../places/builtin'
import { PlaceProblem, type PlaceAdapter } from '../places/types'
import { keepAnswer, keepRoads, keptAnswer, keptRoads, takeLookups, type PlaceUseKind } from './placeCache'
import { placeCompany, placesNowOf, type PlaceCompany } from './placeEnv'

/**
 * The one door for places and roads (#1270, D467): what a guest types, a place
 * they chose, what is at a point, and minutes by road to many places at once.
 * Whoever is chosen in System → Planner answers; our own list and straight
 * line answer when nobody is, and whenever a company can't. docs/code/79-places.md
 *
 * - **It never throws for a company's failure,** and says who answered (`by`).
 * - **What is typed, and where anyone is, is never logged or traced:** only the
 *   company and a code.
 * - **A company hears as little as does the job:** the words, which of its
 *   places was chosen, a start to about a kilometre (`roughly()`), and never
 *   who asked.
 */
export interface PlaceAnswer<T> { by: PlaceProviderId, answer: T }

/** After a company fails, how long it is left alone, so a guest typing isn't kept waiting letter after letter */
export const PLACE_REST_MS = 30_000
/** One event an hour for each company and reason: a bad afternoon is a few lines, not thousands */
const TELL_AGAIN_MS = 3_600_000
const DAY_MS = 86_400_000
const restUntil = new Map<string, number>()
const told = new Map<string, number>()

type Reason = 'timeout' | 'failed' | 'over_cap' | 'too_many'
function fellBack(provider: string, reason: Reason, status: number | null = null) {
  const key = `${provider}:${reason}`
  if (Date.now() - (told.get(key) ?? 0) < TELL_AGAIN_MS) return
  told.set(key, Date.now())
  console.warn(`[places] ${provider}: ${reason}${status ? ` ${status}` : ''}; our own list answers`)
  void trace({ action: 'places.fell_back', level: 'platform', outcome: 'failure', subject: { type: 'platform_setting', id: 'rules.places' }, facts: { tool: provider, reason } })
}

/** A refusal of one question (a 400) says nothing about the next; no answer, a refused key or a server in trouble does */
const isDown = (e: PlaceProblem) => e.code === 'timeout' || e.status === null || e.status >= 500 || [401, 402, 403, 429].includes(e.status)

/** How long our mark on an id is */
const SIGN = 22
function signOf(id: string): string {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Places are not configured' })
  return createHmac('sha256', createHmac('sha256', secret).update('place-id-v1').digest()).update(id).digest('base64url').slice(0, SIGN)
}
const isOurs = (sign: string, id: string) => sign.length === SIGN && timingSafeEqual(Buffer.from(sign.padEnd(SIGN)), Buffer.from(signOf(id)))

export async function placesCompany(): Promise<PlaceCompany | null> {
  const { provider } = await rulesNow(PLACE_RULES)
  return provider === 'builtin' ? null : placeCompany(provider, useRuntimeConfig().places as Parameters<typeof placeCompany>[1])
}
/** For a guest's page: whether to ask the server at all, and whom to name */
export const placesNow = async (): Promise<PlacesNow> => placesNowOf(await placesCompany())

/** For a guest's question: the company their page named to them, or null when it named none, and their address's key, never kept or passed on. Server code asking for the business gives neither */
export interface ForGuest { told: PlaceCompanyId | null, address: string }

export async function placeService(guest?: ForGuest) {
  const [chosen, road] = await Promise.all([placesCompany(), rulesNow(ROAD_RULES)])
  // Switched since their page loaded: a company they weren't told of hears nothing, and no credit or keeping rule is the wrong one's
  const company = guest && chosen?.now.company !== guest.told ? null : chosen
  const own = builtinPlaces(road)
  const provider = company?.adapter.id as Exclude<PlaceProviderId, 'builtin'> | undefined
  const terms = PLACE_TERMS[provider ?? 'builtin']

  /** Ask the company: null when it can't be asked or has no answer, and then our own list answers */
  async function ask<T>(kind: PlaceUseKind, n: number, question: (a: PlaceAdapter) => Promise<T>): Promise<{ answer: T } | null> {
    if (!company || !provider || (restUntil.get(provider) ?? 0) > Date.now()) return null
    try {
      // Our own server costs nothing a look-up, so there is nothing for R39 to count or hold back
      if (!company.ours) {
        const most = await ruleLimits('R39')
        // One address can't use up everyone's month in an afternoon
        if (guest && !Array.from({ length: n }).every(() => allowRequest(`places-day:${guest.address}`, Number(most.address), DAY_MS))) {
          fellBack(provider, 'too_many')
          return null
        }
        if (!await takeLookups(provider, kind, n, Number(most.lookups))) {
          fellBack(provider, 'over_cap')
          return null
        }
      }
      return { answer: await question(company.adapter) }
    }
    catch (e) {
      const problem = e instanceof PlaceProblem ? e : null
      if (problem && isDown(problem)) restUntil.set(provider, Date.now() + PLACE_REST_MS)
      fellBack(provider, problem?.code ?? 'failed', problem?.status)
      return null
    }
  }
  /** The cache is a saving, never a need */
  const orNothing = async <T>(p: Promise<T>, nothing: T): Promise<T> => p.catch(() => {
    console.warn('[places] the cache didn\'t answer')
    return nothing
  })
  // One that holds its own place comes back from a page, so it goes out signed: nobody can name one town and give another's point (D531)
  const holds = !!company && !company.adapter.locateAsks
  const given = (id: string) => `${provider}:${holds ? signOf(id) : ''}${id}`

  return {
    now: placesNowOf(company),

    /** Places for what was typed so far: a town, a landmark, a hotel, an address, a GhanaPost GPS address. `session`: the same for every letter of one search */
    async suggest(typed: string, near?: MapPoint | null, session?: string): Promise<PlaceAnswer<PlaceSuggestion[]>> {
      const words = tidyTyped(typed)
      const from = near ? roughly(near) : null
      if (company && provider && words) {
        const key = `${words.toLowerCase()}|${from ? pointKey(from) : ''}`
        const kept = await orNothing(keptAnswer<PlaceSuggestion[]>(provider, 'suggest', key, terms.suggestions), null)
        const found = kept ? { answer: kept } : await ask('suggest', 1, a => a.suggest(words, { near: from, session }))
        // None found is an answer too, but isn't kept: the place may be on the map tomorrow
        if (found && !kept && found.answer.length) await orNothing(keepAnswer(provider, 'suggest', key, found.answer, terms.suggestions), undefined)
        if (found) return { by: provider, answer: found.answer.map(s => ({ ...s, id: given(s.id) })) }
      }
      return { by: 'builtin', answer: (await own.suggest(words, { near })).map(s => ({ ...s, id: `builtin:${s.id}` })) }
    },

    /** The place behind a suggestion's id. Null when it isn't one, or the company that gave it can't say now */
    async locate(id: string, session?: string): Promise<PlaceAnswer<FoundPlace | null>> {
      const [who, rest] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)]
      if (who === 'builtin') {
        const p = await own.locate(rest)
        return { by: 'builtin', answer: p && { ...p, id } }
      }
      if (!company || !provider || who !== provider || !company.adapter.isId(rest)) return { by: 'builtin', answer: null }
      // The id holds the place: nobody is asked, and only one of ours is read
      if (holds) {
        const [sign, place] = [rest.slice(0, SIGN), rest.slice(SIGN)]
        if (!isOurs(sign, place)) return { by: provider, answer: null }
        const p = await company.adapter.locate(place)
        return { by: provider, answer: p && { ...p, id } }
      }
      const kept = await orNothing(keptAnswer<MapPoint>(provider, 'locate', rest, terms.points), null)
      if (kept) return { by: provider, answer: { id, name: null, lat: kept.lat, lng: kept.lng, town: null, region: null, country: null } }
      const p = (await ask('locate', 1, a => a.locate(rest, { session })))?.answer ?? null
      // Its terms let us keep the point, and nothing else about the place
      if (p) await orNothing(keepAnswer(provider, 'locate', rest, { lat: p.lat, lng: p.lng }, terms.points), undefined)
      return { by: provider, answer: p && { ...p, id } }
    },

    /** What is at a point. For a host putting a pin down, and for rides: the Near you sheet names a guest's own place on the phone (D382) and never asks this */
    async reverse(lat: number, lng: number): Promise<PlaceAnswer<FoundPlace | null>> {
      if (company && provider) {
        const at = nearlySame({ lat, lng })
        const key = pointKey(at)
        const kept = await orNothing(keptAnswer<FoundPlace>(provider, 'reverse', key, terms.suggestions), null)
        const found = kept ? { answer: kept } : await ask('reverse', 1, a => a.reverse(at.lat, at.lng))
        if (found?.answer && !kept) await orNothing(keepAnswer(provider, 'reverse', key, found.answer, terms.suggestions), undefined)
        if (found?.answer) return { by: provider, answer: { ...found.answer, id: given(found.answer.id), lat, lng } }
      }
      const p = await own.reverse(lat, lng)
      return { by: 'builtin', answer: p && { ...p, id: `builtin:${p.id}` } }
    },

    /** Minutes and km by road from one place to each of `to`, in its order. `by` is our own when no road came from the company */
    async roads(from: MapPoint, to: MapPoint[]): Promise<PlaceAnswer<RoadTime[]>> {
      const estimates = await own.roads(from, to) as RoadTime[]
      if (!company || !provider || !to.length) return { by: 'builtin', answer: estimates }
      const start = roughly(from)
      const spots = new Map(to.map(p => [pointKey(nearlySame(p)), nearlySame(p)]))
      const known = await orNothing(keptRoads(provider, pointKey(start), [...spots.keys()], terms.roads), new Map<string, RoadTime>())
      const missing = [...spots].filter(([k]) => !known.has(k))
      const fresh = new Map<string, RoadTime>()
      for (let i = 0; i < missing.length; i += company.adapter.roadsMost) {
        const some = missing.slice(i, i + company.adapter.roadsMost)
        const got = await ask('roads', some.length, a => a.roads(start, some.map(([, p]) => p)))
        if (!got) break
        got.answer.forEach((r, j) => { if (r) fresh.set(some[j]![0], r) })
      }
      await orNothing(keepRoads(provider, pointKey(start), fresh, terms.roads), undefined)
      const road = (p: MapPoint) => fresh.get(pointKey(nearlySame(p))) ?? known.get(pointKey(nearlySame(p)))
      // Within a kilometre is "right here", as our own list has it: the start is only known that closely
      return { by: fresh.size || known.size ? provider : 'builtin', answer: to.map((p, i) => estimates[i]!.minutes === 0 ? estimates[i]! : road(p) ?? estimates[i]!) }
    }
  }
}

/** For the unit tests */
export function forgetPlaceTroubles() {
  restUntil.clear()
  told.clear()
}
