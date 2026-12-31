import type { FoundPlace } from '../../shared/utils/places'
import { isPoint } from '../../shared/utils/places'
import { PlaceProblem, type PlaceFetch } from './types'

/** A guest is waiting: longer than this and our own list answers */
export const PLACE_WAIT_MS = 3000
/** Lines under what was typed */
export const SUGGESTIONS_MOST = 5

/** Ask a map company. Whatever goes wrong comes back as a code alone: its own message, and the address with the key in it, go nowhere */
export async function askCompany<T>(fetcher: PlaceFetch, url: string | URL, init: { method?: string, headers?: Record<string, string>, body?: unknown } = {}): Promise<T> {
  const stop = AbortSignal.timeout(PLACE_WAIT_MS)
  let status: number | null = null
  try {
    const res = await fetcher(String(url), {
      method: init.method ?? 'GET', signal: stop,
      headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
      ...(init.body ? { body: JSON.stringify(init.body) } : {})
    })
    status = res.status
    if (res.ok) return await res.json() as T
  }
  catch {
    throw new PlaceProblem(stop.aborted ? 'timeout' : 'failed', status)
  }
  throw new PlaceProblem('failed', status)
}

/**
 * An id that holds its own place, for companies that give the point with the
 * suggestion: `locate()` then asks nobody, and nothing needs keeping. It comes
 * back from the guest's page, so it is read as something a stranger wrote.
 */
export function idWithPlace(p: Omit<FoundPlace, 'id'>): string {
  return Buffer.from(JSON.stringify([p.name, Math.round(p.lat * 1e5) / 1e5, Math.round(p.lng * 1e5) / 1e5, p.town, p.region, p.country])).toString('base64url')
}
export function placeInId(id: string): FoundPlace | null {
  let v: unknown
  try {
    v = JSON.parse(Buffer.from(id, 'base64url').toString('utf8'))
  }
  catch { return null }
  if (!Array.isArray(v) || !isPoint(v[1], v[2])) return null
  const words = (x: unknown) => typeof x === 'string' && x ? x.slice(0, 80) : null
  return { id, name: words(v[0]), lat: v[1], lng: v[2], town: words(v[3]), region: words(v[4]), country: words(v[5]) }
}

/** "Greater Accra Region" is said "Greater Accra", as our own list has it */
export const regionWords = (r: string | null | undefined): string | null => r ? r.replace(/\s+Region$/i, '').trim() || null : null
/** "Osu, Accra": what a place is in, each once and never its own name */
export const areaWords = (name: string, ...parts: Array<string | null | undefined>): string | null =>
  [...new Set(parts.filter((p): p is string => !!p && p !== name))].slice(0, 2).join(', ') || null
export const minutesOf = (seconds: number): number => Math.round(seconds / 60)
export const kmOf = (metres: number): number => Math.round(metres / 100) / 10
