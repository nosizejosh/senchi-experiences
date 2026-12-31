import { createHash } from 'node:crypto'
import { and, eq, isNull, notInArray, sql } from 'drizzle-orm'
import { platformSetting, testCase, testPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { unreleasedNotes } from '../../../shared/shared/utils/unreleased'
import { areaOf, parseRetestLine, parseTestPlan, retestBlocks, type ParsedPlan, type PlanTest } from '../../shared/utils/testPlanMd'

/**
 * The master test plan (#484, D156), read from the deployed files:
 * docs/test-plans/<area>.md bundled as server assets (nuxt.config.ts). The
 * files are the source; the database keeps each plan's tests by number so
 * rounds and reports can point at them. `syncTestPlans()` loads the files
 * into the database when the server starts and when a sys-admin presses
 * Load again: new tests are added, changed ones updated, and any no longer
 * live (marked retired, or gone) retired, never deleted (D64).
 */


export interface PlanFile { file: string, area: string, plan: ParsedPlan, errors: string[] }
let cache: { files: PlanFile[], hash: string } | null = null

/** Every plan file, parsed once per server start (the files are part of the build) */
export async function loadPlanFiles() {
  if (cache && !import.meta.dev) return cache
  const store = useStorage('assets:testplans')
  const keys = (await store.getKeys()).filter(k => k.endsWith('.md') && !/(^|:)README\.md$/i.test(k)).sort()
  const files: PlanFile[] = []
  const h = createHash('sha256')
  for (const key of keys) {
    const md = String(await store.getItem(key) ?? '')
    const area = areaOf(key)
    h.update(`${area}\n${md}\n`)
    files.push({ file: `${area}.md`, area, ...parseTestPlan(md, `${area}.md`) })
  }
  cache = { files, hash: h.digest('hex').slice(0, 16) }
  return cache
}

/** The live test by plan name and number, from the files */
export async function planTest(planName: string, number: string): Promise<{ file: PlanFile, test: PlanTest } | null> {
  const { files } = await loadPlanFiles()
  const file = files.find(f => f.plan.name === planName)
  const test = file?.plan.tests.find(t => t.number === number)
  return file && test ? { file, test } : null
}

const SYNC_KEY = 'testlab.plans.synced'
export interface SyncResult { plans: number, added: number, updated: number, unchanged: number, retired: number, skipped: string[], hash: string, alreadyLoaded?: boolean }

/**
 * Load the files into the database. One server at a time (an advisory lock);
 * a plan with format errors, or one missing a number the Test Lab already has
 * (half a plan), is skipped whole and named in the result, so a bad file
 * never retires its tests. `force` loads even when these files were loaded
 * before. With more than one server (a deploy's overlap), the last to load
 * wins until the next start; Phase 0 runs one Railway instance.
 */
export async function syncTestPlans(opts: { force?: boolean } = {}): Promise<SyncResult> {
  const { files, hash } = await loadPlanFiles()
  return getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('testlab.plans.sync'))`)
    const [done] = await tx.select({ value: platformSetting.value }).from(platformSetting).where(eq(platformSetting.key, SYNC_KEY)).limit(1)
    const result: SyncResult = { plans: 0, added: 0, updated: 0, unchanged: 0, retired: 0, skipped: [], hash }
    if (!opts.force && (done?.value as { hash?: string } | undefined)?.hash === hash) return { ...result, alreadyLoaded: true }
    for (const f of files) {
      if (f.errors.length || !f.plan.name) { result.skipped.push(`${f.file}: ${f.errors[0] ?? 'no name'}`); continue }
      const [existing] = await tx.select({ id: testPlan.id }).from(testPlan).where(eq(testPlan.name, f.plan.name)).limit(1)
      const before = existing ? await tx.select().from(testCase).where(eq(testCase.planId, existing.id)) : []
      // A file never drops a number (D159): one that does is half a plan, so loading it would retire the rest
      const inFile = new Set(f.plan.tests.map(t => t.number))
      const missing = before.filter(c => !inFile.has(c.number)).map(c => c.number)
      if (missing.length) {
        result.skipped.push(`${f.file}: lacks ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` and ${missing.length - 5} more` : ''} that the Test Lab has; keep each as "· retired"`)
        continue
      }
      const [plan] = await tx.insert(testPlan).values({ name: f.plan.name, docUrl: null })
        .onConflictDoUpdate({ target: testPlan.name, set: { docUrl: null, updatedAt: new Date() } })
        .returning({ id: testPlan.id })
      const planId = plan!.id
      result.plans++
      const byNumber = new Map(before.map(c => [c.number, c]))
      const live = f.plan.tests.filter(t => !t.retired)
      for (const t of live) {
        const row = { section: t.section, number: t.number, title: t.title.slice(0, 300), minutes: t.minutes, access: t.access, sortOrder: t.sortOrder }
        const old = byNumber.get(t.number)
        if (!old) {
          await tx.insert(testCase).values({ planId, ...row })
          result.added++
        }
        else if (old.section !== row.section || old.title !== row.title || old.minutes !== row.minutes || old.access !== row.access || old.sortOrder !== row.sortOrder || old.retiredAt) {
          await tx.update(testCase).set({ ...row, retiredAt: null }).where(eq(testCase.id, old.id))
          result.updated++
        }
        else result.unchanged++
      }
      const keep = live.map(t => t.number)
      const retired = await tx.update(testCase).set({ retiredAt: new Date() })
        .where(and(eq(testCase.planId, planId), isNull(testCase.retiredAt), keep.length ? notInArray(testCase.number, keep) : sql`true`))
        .returning({ id: testCase.id })
      result.retired += retired.length
    }
    await tx.insert(platformSetting).values({ key: SYNC_KEY, value: { hash, at: new Date().toISOString() } })
      .onConflictDoUpdate({ target: platformSetting.key, set: { value: { hash, at: new Date().toISOString() }, updatedAt: new Date() } })
    return result
  })
}

let started: Promise<SyncResult | null> | null = null
/** Load the files once per server start; reads wait for it, and a failure is logged, not thrown */
export function ensureTestPlansLoaded() {
  started ??= syncTestPlans().then((r) => {
    if (!r.alreadyLoaded) console.log(`[testlab] test plans loaded from files: ${r.plans} plans, ${r.added} added, ${r.updated} updated, ${r.retired} retired${r.skipped.length ? `; skipped ${r.skipped.join('; ')}` : ''}`)
    return r
  }).catch((e: unknown) => {
    console.error('[testlab] could not load the test plans:', e instanceof Error ? e.message : e)
    started = null
    return null
  })
  return started
}

/**
 * What changed (D93): the sections named under Retest in docs/unreleased/
 * (on the test site now) and in the latest release of docs/releases.md.
 */
export async function planChanges(files: PlanFile[]) {
  const docs = useStorage('assets:docs')
  const plans = files.map(f => ({ area: f.area, name: f.plan.name, sections: f.plan.sections.map(s => s.letter) }))
  const read = (md: string) => retestBlocks(md).map(b => ({
    version: b.version,
    date: b.date,
    items: b.lines.map(l => parseRetestLine(l, plans)).filter((x): x is NonNullable<typeof x> => !!x && x.sections.length > 0)
  }))
  const unreleased = read(await unreleasedNotes(docs))[0] ?? null
  const latest = read(String(await docs.getItem('releases.md') ?? ''))[0] ?? null
  return { unreleased, latest }
}
