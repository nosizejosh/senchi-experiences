import { and, eq, isNull, sql } from 'drizzle-orm'
import { ourPlace, starterPlace, starterRun } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { doubles, samePlace, STARTER_KINDS, starterFrom, type StarterRow } from '../../shared/utils/starter'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { STARTER_RULES } from '../../shared/utils/starterRules'
import type { FieldTx } from './prospects'
import { oldRows } from './starter'
import { settleStarter } from './starterSettle'

/**
 * Reads PlacesGH's open data (https://placesgh.dev, ODbL) into `starter_place`
 * (#1306, D480), page by page over its public API: no key, no copy of its
 * app. Slower than the 60 questions a minute it allows. What comes back is a
 * stranger's text: `starterFrom()` takes a few answers and drops the rest.
 */
export const STARTER_QUEUE = 'starter.import'
const BASE = 'https://api.placesgh.dev'
const PAGE = 100
/** No list of theirs is near this long; a cursor that never ends stops here */
const PAGES_MOST = 400
const WAIT_MS = 20_000
const TRIES = 4
const BEAT_MS = 30_000
const BODY_MOST = 4 * 1024 * 1024

/** A stand-in on localhost, for the smoke test; never in production */
export function starterBase(env: Record<string, string | undefined> = process.env): { base: string, everyMs: number } {
  const asked = String(env.NUXT_STARTER_TEST_BASE || '').trim().replace(/\/$/, '')
  return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(asked) && env.NUXT_SITE_ENV !== 'production' ? { base: asked, everyMs: 0 } : { base: BASE, everyMs: 1100 }
}
/** Said on the page, so in our words; what they answered is never shown or logged */
export class StarterStopped extends Error {}
export interface StarterPage { data: unknown[], next: string | null }
type Get = (url: string, init: RequestInit) => Promise<Response>
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))

const asJson = (body: string) => {
  try { return JSON.parse(body) as { data?: unknown, next_cursor?: unknown } | null }
  catch { return null }
}

/** One page. Asked to wait, it waits as long as it is told, up to two minutes; no answer is tried again */
export async function readPage(path: string, get: Get = fetch, wait = pause): Promise<StarterPage> {
  const { base } = starterBase()
  for (let i = 1; ; i++) {
    const res = await get(`${base}${path}`, { headers: { 'accept': 'application/json', 'user-agent': `${siteBrand().name.replace(/[^A-Za-z0-9]/g, '') || 'Site'}/1.0 (starter places)` }, redirect: 'error', signal: AbortSignal.timeout(WAIT_MS) }).catch(() => null)
    if (res?.ok) {
      const body = await res.text().catch(() => '')
      const v = body.length <= BODY_MOST ? asJson(body) : null
      if (!v || !Array.isArray(v.data)) throw new StarterStopped('What came back wasn\'t what we expected. Nothing more was read.')
      return { data: v.data, next: typeof v.next_cursor === 'string' && v.next_cursor ? v.next_cursor.slice(0, 500) : null }
    }
    if (i >= TRIES) throw new StarterStopped(res?.status === 429 ? 'They asked us to slow down for now. Start again later: what came in stays.' : 'They didn\'t answer. Start again later: what came in stays.')
    await wait(res?.status === 429 ? Math.min(120, Math.max(1, Number(res.headers.get('retry-after')) || 30)) * 1000 : i * 2000)
  }
}

/** Every list we read, the towns last: the longest, and the least missed if it stops */
const LISTS: Array<{ kind: 'place' | 'town', path: string }> = [...Object.keys(STARTER_KINDS).map(k => ({ kind: 'place' as const, path: `/v1/places?category=${encodeURIComponent(k)}&limit=${PAGE}` })), { kind: 'town', path: `/v1/localities?limit=${PAGE}` }]

type Counts = Pick<typeof starterRun.$inferInsert, 'pages' | 'added' | 'passed'>
/** Its run's row is held while anything is written, and nothing is once the run has ended: finished with, or started again, meanwhile */
async function whileOpen(runId: string, work: (tx: FieldTx) => Promise<unknown>, counts: Counts = {}): Promise<boolean> {
  return await getAdminDB().transaction(async (tx) => {
    const open = await tx.update(starterRun).set({ beatAt: new Date(), ...counts }).where(and(eq(starterRun.id, runId), isNull(starterRun.endedAt))).returning({ id: starterRun.id })
    if (open.length) await work(tx)
    return open.length > 0
  })
}
async function keepPage(tx: FieldTx, rows: StarterRow[], at: Date) {
  if (!rows.length) return
  await tx.insert(starterPlace).values(rows.map(r => ({ ...r, readAt: at }))).onConflictDoUpdate({
    target: starterPlace.id,
    set: Object.fromEntries(['use', 'what', 'name', 'lat', 'lng', 'town', 'region'].map(c => [c, sql.raw(`excluded."${c}"`)]).concat([['readAt', sql.raw('excluded."read_at"')]])),
    // One a scout settled stays settled
    setWhere: isNull(starterPlace.outcome)
  })
}

export async function importStarter(runId: string, get?: Get) {
  const at = new Date()
  const { everyMs } = starterBase()
  let [pages, added, passed] = [0, 0, 0]
  const end = (problem: string | null) => getAdminDB().update(starterRun).set({ endedAt: new Date(), pages, added, passed, problem }).where(and(eq(starterRun.id, runId), isNull(starterRun.endedAt))).returning({ id: starterRun.id })
  // A long wait we were asked for still says it is alive
  const wait = async (ms: number) => {
    for (let left = ms; left > 0; left -= BEAT_MS) {
      await pause(Math.min(left, BEAT_MS))
      await whileOpen(runId, async () => {})
    }
  }
  try {
    // Read before any transaction: a second connection inside one can use up the pool
    const { sameMetres } = await rulesNow(STARTER_RULES)
    if (!await whileOpen(runId, async () => {})) return
    for (const list of LISTS) {
      let cursor: string | null = null
      for (let i = 0; ; i++) {
        if (i >= PAGES_MOST) throw new StarterStopped('One list didn\'t end. Nothing more was read.')
        const page: StarterPage = await readPage(`${list.path}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, get, wait)
        // The same id twice in a page would refuse the whole page
        const rows = [...new Map(page.data.map(v => starterFrom(list.kind, v)).filter(r => r !== null).map(r => [r.id, r])).values()]
        pages++
        added += rows.length
        passed += page.data.length - rows.length
        if (!await whileOpen(runId, tx => keepPage(tx, rows, at), { pages, added, passed })) return
        if (!page.next || page.next === cursor) break
        cursor = page.next
        await pause(everyMs)
      }
    }
    if (!await whileOpen(runId, tx => tidy(tx, at, Number(sameMetres)))) return
    if ((await end(null)).length) await trace({ action: 'starter.imported', level: 'platform', subject: { type: 'starter_run', id: runId }, facts: { pages, added, passed } })
  }
  catch (e) {
    console.error('[starter] the import stopped:', (e as Error).name)
    await end(e instanceof StarterStopped ? e.message : 'Something went wrong on our side. Start again: what came in stays.')
  }
}

/** Once everything is in: what they no longer have goes, the same place twice becomes one, and what we proved already is settled */
async function tidy(tx: FieldTx, at: Date, metres: number) {
  await tx.delete(starterPlace).where(oldRows(at))
  const rows = (await tx.select().from(starterPlace).where(isNull(starterPlace.outcome)).orderBy(starterPlace.id)).map(r => ({ id: r.id, name: r.name!, use: r.use!, lat: r.lat!, lng: r.lng! }))
  await settleStarter(tx, doubles(rows, metres), 'double')
  const ours = await tx.select({ name: ourPlace.name, use: ourPlace.use, lat: ourPlace.lat, lng: ourPlace.lng }).from(ourPlace).where(isNull(ourPlace.offAt))
  await settleStarter(tx, rows.filter(r => ours.some(o => samePlace(o, r, metres))).map(r => r.id), 'have_it')
}
