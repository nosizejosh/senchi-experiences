import { describe, expect, it, vi } from 'vitest'
import { baseStandIn, fetchBaseList } from '../../../layers/field/server/utils/baseFetch'
import { PLACES_PAGE, TOWNS_PAGE } from './fixtures/placesgh'

/** Answers each address in turn; no network */
function theirs(answers: Array<{ status?: number, body?: unknown, after?: string } | Error>) {
  const asked: URL[] = []
  const waited: number[] = []
  const fake = vi.fn(async (url: URL) => {
    asked.push(new URL(url))
    const a = answers[asked.length - 1]
    if (!a) throw new Error(`nothing for ${url}`)
    if (a instanceof Error) throw a
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: a.after ? { 'retry-after': a.after } : {} })
  })
  return { asked, waited, o: { base: 'https://places.test', fetch: fake as unknown as typeof fetch, wait: async (ms: number) => { waited.push(ms) } } }
}
const places = { body: PLACES_PAGE }
const towns = { body: TOWNS_PAGE }

describe('reading PlacesGH\'s list (#1306, D482)', () => {
  it('follows every page of both lists, a page at a time, slower than they allow', async () => {
    const t = theirs([{ body: { ...PLACES_PAGE, next_cursor: 'two' } }, { body: { data: [{ ...PLACES_PAGE.data[0], id: 'gh_pl_1b1b1b1b1b1b' }], next_cursor: null } }, towns])
    const list = await fetchBaseList(t.o)
    expect([list.places.length, list.towns.length, list.skipped]).toEqual([5, 2, 0])
    expect(t.asked.map(u => u.pathname + u.search)).toEqual(['/v1/places?include_unverified=true&limit=100', '/v1/places?include_unverified=true&limit=100&cursor=two', '/v1/localities?limit=100'])
    // 60 a minute is their limit without a key
    expect(t.waited).toHaveLength(2)
    for (const ms of t.waited) expect(ms).toBeGreaterThan(1000)
  })
  it('waits as long as it is told to when it asks too fast, and gives up when that is the day\'s limit', async () => {
    const t = theirs([{ status: 429, after: '7' }, places, towns])
    expect((await fetchBaseList(t.o)).places).toHaveLength(4)
    expect(t.waited[0]).toBe(7000)
    await expect(fetchBaseList(theirs([{ status: 429, after: '40000' }]).o)).rejects.toMatchObject({ reason: 'too_many' })
  })
  it('asks again when they are down, four times in all', async () => {
    expect((await fetchBaseList(theirs([{ status: 503 }, new Error('reset'), places, towns]).o)).towns).toHaveLength(2)
    const t = theirs([{ status: 503 }, { status: 503 }, new Error('reset'), { status: 500 }, places])
    await expect(fetchBaseList(t.o)).rejects.toMatchObject({ reason: 'no_answer' })
    expect(t.asked).toHaveLength(4)
  })
  it('asks again for an answer that is cut off on the way', async () => {
    const t = theirs([places, places, towns])
    let first = true
    const cut = async (url: URL, init: RequestInit) => {
      const res = await (t.o.fetch as unknown as (u: URL, i: RequestInit) => Promise<Response>)(url, init)
      if (!first) return res
      first = false
      return new Response((await res.text()).slice(0, 200), { status: 200 })
    }
    expect((await fetchBaseList({ ...t.o, fetch: cut as unknown as typeof fetch })).places).toHaveLength(4)
    expect(t.asked).toHaveLength(3)
  })
  it('never guesses at an answer it doesn\'t know', async () => {
    for (const body of [{ results: [] }, { data: [] }, { data: PLACES_PAGE.data, next_cursor: '' }, { data: [], next_cursor: 'more' }, []]) await expect(fetchBaseList(theirs([{ body }]).o), JSON.stringify(body)).rejects.toMatchObject({ reason: 'odd_answer' })
    await expect(fetchBaseList(theirs([{ status: 404 }]).o)).rejects.toMatchObject({ reason: 'odd_answer' })
    // A page that leads to itself
    await expect(fetchBaseList(theirs([{ body: { ...PLACES_PAGE, next_cursor: 'x' } }, { body: { ...PLACES_PAGE, next_cursor: 'x' } }]).o)).rejects.toMatchObject({ reason: 'odd_answer' })
  })
  it('leaves out a row it can\'t read, but not a list of them', async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ ...PLACES_PAGE.data[0], id: `gh_pl_${String(i).padStart(12, '0')}` }))
    expect(await fetchBaseList(theirs([{ body: { data: [...many, { id: 'odd' }], next_cursor: null } }, towns]).o)).toMatchObject({ skipped: 1, unread: ['odd'] })
    await expect(fetchBaseList(theirs([{ body: { data: [...many.slice(0, 5), {}, {}], next_cursor: null } }, towns]).o)).rejects.toMatchObject({ reason: 'odd_answer' })
  })
  it('a stand-in only on localhost, and never in production', () => {
    expect(baseStandIn({ NUXT_BASE_PLACES_TEST_BASE: 'http://localhost:4021/' })).toBe('http://localhost:4021')
    expect(baseStandIn({ NUXT_BASE_PLACES_TEST_BASE: 'http://localhost:4021', NUXT_SITE_ENV: 'production' })).toBeNull()
    expect(baseStandIn({ NUXT_BASE_PLACES_TEST_BASE: 'https://example.com' })).toBeNull()
    expect(baseStandIn({})).toBeNull()
  })
})
