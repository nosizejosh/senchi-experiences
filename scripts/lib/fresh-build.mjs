/**
 * Stale-build guard for the *-check.mjs scripts (#442, D138). A check that runs
 * against a production build older than the code just changed fails in ways
 * that look like code bugs until the rebuild (#46, `listWeek`). Every check
 * calls requireFreshBuild(baseUrl) first. Against localhost it compares the
 * build's time (`.output/nitro.json`) with the newest source file and stops
 * with "the build is older than <file>: run npm run build".
 *
 * It then asks the server itself which build it runs (#1362, D521): one that
 * was never restarted after a rebuild answers with the old code, and passed.
 *
 * Only localhost is checked (a dev server has no `.output`, so there is
 * nothing to compare). FRESH_BUILD_SKIP=1 turns it off; the smoke test's
 * groups set it, because their build comes from the run's build job and is
 * checked by its commit instead (D233).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
// What goes into the build. Docs and tests don't, so changing them is not stale.
const SOURCE_DIRS = ['layers', 'server', 'shared', 'app', 'seeds']
const SOURCE_FILES = ['nuxt.config.ts', 'guest-chunk.ts', 'pwa-options.ts', 'package.json']
const SKIP_DIRS = new Set(['node_modules', '.nuxt', '.output', 'tests', '__tests__'])

export const isLocal = (baseUrl) => {
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseUrl).hostname) } catch { return false }
}

/** The newest source file under `dir` (default: the repository), as { path, mtimeMs }. */
export function newestSource(dir = root) {
  let newest = { path: '', mtimeMs: 0 }
  const see = (p) => {
    const m = statSync(p).mtimeMs
    if (m > newest.mtimeMs) newest = { path: relative(dir, p).replace(/\\/g, '/'), mtimeMs: m }
  }
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(join(d, e.name)) } else if (!e.name.endsWith('.md')) see(join(d, e.name))
    }
  }
  for (const s of SOURCE_DIRS) if (existsSync(join(dir, s))) walk(join(dir, s))
  for (const f of SOURCE_FILES) if (existsSync(join(dir, f))) see(join(dir, f))
  return newest
}

/** When the build was made: nitro.json's `date`, else that file's own time; null if there is no build. */
export function builtAt(dir = root) {
  const f = join(dir, '.output/nitro.json')
  if (!existsSync(f)) return null
  const d = Date.parse(JSON.parse(readFileSync(f, 'utf8')).date ?? '')
  return Number.isNaN(d) ? statSync(f).mtimeMs : d
}

// Run by another node, so that requireFreshBuild() stays a plain call in every check
const ASK = `try { const r = await fetch(process.argv[1], { signal: AbortSignal.timeout(10_000) }); process.stdout.write(JSON.stringify({ status: r.status, body: await r.json().catch(() => null) })) } catch (e) { const c = e.cause; process.stdout.write(JSON.stringify({ error: c?.code ?? c?.errors?.[0]?.code ?? c?.message ?? e.name })) }`

/** What the server answers at /api/health, or `{ error }`: why it didn't */
function askHealth(baseUrl) {
  // Not the check's own preloads (scripts/lib/leftovers.mjs), and never through a proxy
  const env = { ...process.env }
  delete env.NODE_OPTIONS
  delete env.NODE_USE_ENV_PROXY
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', ASK, new URL('/api/health', baseUrl).href], { encoding: 'utf8', env, timeout: 15_000 })
  try { return JSON.parse(r.stdout) } catch { return { error: r.error?.code ?? 'it couldn\'t be asked' } }
}

/**
 * The message to stop with when the server runs a build older than `built`,
 * .output's; else null. Nothing answering is fine: several checks start their
 * own server, which reads .output as it is.
 */
function staleServerMessage(baseUrl, built) {
  const health = askHealth(baseUrl)
  // Only a refused connection means nothing is there
  if (health.error === 'ECONNREFUSED') return null
  const where = `the server on ${baseUrl.replace(/\/$/, '')}`
  if (health.error) return `${where} didn't answer /api/health (${health.error}): restart it`
  // It always answers 200; built over, it can't load what it hasn't used yet
  if (health.status >= 500) return `${where} answers /api/health with ${health.status}: restart it`
  if (health.body?.ok !== true) return null
  const said = health.body.built
  if (said === undefined) return `${where} doesn't say which build it runs, so it was built before .output: restart it`
  // null: a dev server or production, which can't be judged
  return said !== null && Date.parse(said) < built ? `${where} runs the build of ${said}, older than .output (${new Date(built).toISOString()}): restart it` : null
}

/** The message to stop with, or null when the build and the server are fresh or can't be judged. */
export function staleBuildMessage(baseUrl, dir = root) {
  if (process.env.FRESH_BUILD_SKIP === '1' || !isLocal(baseUrl)) return null
  const built = builtAt(dir)
  if (built === null) return null
  const n = newestSource(dir)
  // A second of slack: the build can finish within the second its newest input changed.
  if (n.mtimeMs > built + 1000) return `the build is older than ${n.path}: run npm run build`
  return staleServerMessage(baseUrl, built)
}

export function requireFreshBuild(baseUrl, dir = root) {
  const message = staleBuildMessage(baseUrl, dir)
  if (message) {
    console.error(`FAIL ${message} (FRESH_BUILD_SKIP=1 to run anyway)`)
    process.exit(1)
  }
}
