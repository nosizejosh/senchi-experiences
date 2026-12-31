import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { readBasePlace, readBaseTown, type BasePlaceRow, type BaseReadFailure, type BaseTownRow } from '../../shared/utils/basePlaces'

/**
 * Reads PlacesGH's public list, page by page, into memory (#1306, D482):
 * about 360 pages of 100, one at a time and slower than the 60 a minute they
 * allow without a key. Nothing is written here, so a read that breaks off
 * changes nothing. Its shapes: docs/code/84-starter-places.md.
 */
export class BaseReadError extends Error {
  constructor(public reason: BaseReadFailure) { super(reason) }
}

const PLACES_GH = 'https://api.placesgh.dev'
/** A stand-in on localhost, for the smoke test; never in production */
export function baseStandIn(env: Record<string, string | undefined> = process.env): string | null {
  const asked = String(env.NUXT_BASE_PLACES_TEST_BASE || '').trim().replace(/\/$/, '')
  return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(asked) && env.NUXT_SITE_ENV !== 'production' ? asked : null
}

export interface BaseList { places: BasePlaceRow[], towns: BaseTownRow[], skipped: number, /** Their ids of rows we couldn't read this time: still on their list, so not gone */ unread: string[] }
export interface FetchOptions { base?: string, fetch?: typeof fetch, wait?: (ms: number) => Promise<void>, /** After each page, how many rows so far */ onPage?: (soFar: number) => Promise<void> | void }

/** Between two pages: 50 a minute at most */
const PACE_MS = 1200
const TRIES = 4
/** Longer than this and it is the day's limit, not the minute's */
const LONGEST_WAIT_S = 120
/** Three times what they have today; a list with no end stops here */
const MOST_PAGES = 1200
/** More unreadable rows than this in a hundred, and their list isn't what we think it is */
const SKIPPED_PERCENT = 5

export async function fetchBaseList(o: FetchOptions = {}): Promise<BaseList> {
  const standIn = baseStandIn()
  const base = o.base ?? standIn ?? PLACES_GH
  const get = o.fetch ?? fetch
  const wait = o.wait ?? (ms => new Promise<void>(r => setTimeout(r, ms)))
  const pace = standIn && base === standIn ? 0 : PACE_MS
  const agent = `${siteBrand().name.replace(/[^A-Za-z0-9]/g, '') || 'Site'}/1.0 (monthly copy)`
  let pages = 0
  let seen = 0
  let skipped = 0
  const unread: string[] = []

  async function page(url: URL): Promise<{ data: unknown[], next: string | null }> {
    for (let i = 1; ; i++) {
      let res: Response | null = null
      try { res = await get(url, { headers: { 'accept': 'application/json', 'user-agent': agent }, redirect: 'error', signal: AbortSignal.timeout(30_000) }) }
      catch { /* no signal their end, or too slow: asked again below */ }
      // An answer cut off on the way is no answer, and is asked for again
      const body = res?.ok ? await res.json().catch(() => undefined) as { data?: unknown, next_cursor?: unknown } | null | undefined : undefined
      if (res?.ok && body !== undefined) {
        if (!Array.isArray(body?.data) || !(body.next_cursor === null || (typeof body.next_cursor === 'string' && body.next_cursor))) throw new BaseReadError('odd_answer')
        return { data: body.data, next: body.next_cursor as string | null }
      }
      const slowDown = res?.status === 429
      const after = Number(res?.headers.get('retry-after') ?? 0)
      if (slowDown && after > LONGEST_WAIT_S) throw new BaseReadError('too_many')
      // A no that asking again won't change
      if (res && !res.ok && !slowDown && res.status < 500) throw new BaseReadError('odd_answer')
      if (i === TRIES) throw new BaseReadError(slowDown ? 'too_many' : 'no_answer')
      await wait(slowDown && after > 0 ? after * 1000 : 2000 * 2 ** i)
    }
  }

  async function all<T extends { id: string }>(path: string, query: Record<string, string>, read: (raw: unknown) => T | null): Promise<T[]> {
    const rows = new Map<string, T>()
    let cursor: string | null = null
    do {
      if (++pages > MOST_PAGES) throw new BaseReadError('odd_answer')
      if (pages > 1 && pace) await wait(pace)
      const url = new URL(path, base)
      for (const [k, v] of Object.entries({ ...query, limit: '100', ...(cursor ? { cursor } : {}) })) url.searchParams.set(k, v)
      const { data, next }: { data: unknown[], next: string | null } = await page(url)
      // The same page again, or an empty one with more to come, would go on for ever
      if (next && (next === cursor || !data.length)) throw new BaseReadError('odd_answer')
      for (const raw of data) {
        const row = read(raw)
        if (row) rows.set(row.id, row)
        else {
          skipped++
          const { id } = (raw ?? {}) as { id?: unknown }
          if (typeof id === 'string') unread.push(id)
        }
      }
      seen += data.length
      cursor = next
      await o.onPage?.(seen)
    } while (cursor)
    return [...rows.values()]
  }

  // Asked for in so many words, so a change of their default doesn't halve the list
  const places = await all('/v1/places', { include_unverified: 'true' }, readBasePlace)
  const towns = await all('/v1/localities', {}, readBaseTown)
  if (skipped * 100 > seen * SKIPPED_PERCENT) throw new BaseReadError('odd_answer')
  return { places, towns, skipped, unread }
}
