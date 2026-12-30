import type { FoundPlace, MapPoint, PlaceProviderId, PlaceSuggestion, RoadTime } from '../../shared/utils/places'

/**
 * What every provider answers, the same way (#1270, D467). An adapter only
 * asks and translates: the cache, the month's limit and falling back to our
 * own list are the service's (`placeService()`). It throws `PlaceProblem` when
 * it has no answer, and never a message of its own: a company's error can
 * repeat what was typed, and an address can hold the key.
 */
export interface PlaceAdapter {
  id: PlaceProviderId
  /** At most `SUGGESTIONS_MOST`, best first */
  suggest: (typed: string, ask: { near?: MapPoint | null, session?: string }) => Promise<PlaceSuggestion[]>
  /** Null: no such place */
  locate: (id: string, ask?: { session?: string }) => Promise<FoundPlace | null>
  /** Null: nothing with a name there */
  reverse: (lat: number, lng: number) => Promise<FoundPlace | null>
  /** One answer for each of `to`, in its order; null where there is no road */
  roads: (from: MapPoint, to: MapPoint[]) => Promise<Array<RoadTime | null>>
  /** Does `locate()` ask the company? Where the id holds the point, it doesn't, and it costs nothing */
  locateAsks: boolean
  /** Could this be one of its ids? Asked before a look-up is counted, as anyone can send anything */
  isId: (id: string) => boolean
  /** The most places one question about roads may have */
  roadsMost: number
}

export type PlaceProblemCode = 'timeout' | 'failed'
export class PlaceProblem extends Error {
  code: PlaceProblemCode
  /** The company's HTTP status, when it gave one */
  status: number | null
  constructor(code: PlaceProblemCode, status: number | null = null) {
    super(`place provider: ${code}${status ? ` ${status}` : ''}`)
    this.code = code
    this.status = status
  }
}

/** `fetch`, or a stand-in with recorded answers in tests */
export type PlaceFetch = (url: string, init?: { method?: string, headers?: Record<string, string>, body?: string, signal?: AbortSignal }) => Promise<{ ok: boolean, status: number, json: () => Promise<unknown> }>
