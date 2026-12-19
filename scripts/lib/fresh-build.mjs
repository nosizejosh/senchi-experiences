/**
 * Stale-build guard for the *-check.mjs scripts (#442, D138). A check that runs
 * against a production build older than the code just changed fails in ways
 * that look like code bugs until the rebuild (#46, `listWeek`). Every check
 * calls requireFreshBuild(baseUrl) first. Against localhost it compares the
 * build's time (`.output/nitro.json`) with the newest source file and stops
 * with "the build is older than <file>: run npm run build".
 *
 * Only localhost is checked (a dev server has no `.output`, so there is
 * nothing to compare). FRESH_BUILD_SKIP=1 turns it off; the smoke test's
 * groups set it, because their build comes from the run's build job and is
 * checked by its commit instead (D233).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
// What goes into the build. Docs and tests don't, so changing them is not stale.
const SOURCE_DIRS = ['layers', 'server', 'shared', 'app', 'seeds']
const SOURCE_FILES = ['nuxt.config.ts', 'package.json']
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

/** The message to stop with, or null when the build is fresh or can't be judged. */
export function staleBuildMessage(baseUrl, dir = root) {
  if (process.env.FRESH_BUILD_SKIP === '1' || !isLocal(baseUrl)) return null
  const built = builtAt(dir)
  if (built === null) return null
  const n = newestSource(dir)
  // A second of slack: the build can finish within the second its newest input changed.
  return n.mtimeMs > built + 1000 ? `the build is older than ${n.path}: run npm run build` : null
}

export function requireFreshBuild(baseUrl, dir = root) {
  const message = staleBuildMessage(baseUrl, dir)
  if (message) {
    console.error(`FAIL ${message} (FRESH_BUILD_SKIP=1 to run anyway)`)
    process.exit(1)
  }
}
