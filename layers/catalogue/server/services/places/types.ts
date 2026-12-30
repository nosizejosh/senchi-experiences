/**
 * The place service's shape (#1270): what any provider of places and roads
 * answers. The built-in one (`builtin.ts`) is today's towns list and
 * straight-line estimate; the others come with D467, behind the same four
 * calls, so nothing that uses them changes with the provider.
 */
export interface Spot { lat: number, lng: number }

/** `id` finds it again with `locate()`; `region` is null when the provider doesn't say */
export interface Place extends Spot { id: string, name: string, region: string | null }

/** By road, one way. Raw: `shownMinutes()` rounds it for people */
export interface Road { minutes: number, km: number }

export interface PlaceService {
  /** Places whose name fits what was typed, best first; the closest to `near` first among equals */
  suggest: (typed: string, near?: Spot | null) => Promise<Place[]>
  locate: (id: string) => Promise<Place | null>
  /** The nearest named place to a spot, or null when none is near enough to name it by */
  reverse: (lat: number, lng: number) => Promise<Place | null>
  /** One answer for each `to`, in its order; null where there is no road to it */
  roads: (from: Spot, to: Spot[]) => Promise<Array<Road | null>>
}
