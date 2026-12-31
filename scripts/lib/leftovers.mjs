/**
 * Fails a check that leaves rows behind in the tables checks write to (#1290):
 * the next check on the same database then finds them and fails for no reason
 * of its own. Every smoke step loads it into node (scripts/lib/smoke-env.sh),
 * so no check calls it and a new one is covered without doing anything.
 *
 * It notes the ids when a check starts and looks again when it ends. A check
 * whose own KEEP_ variable is set leaves its rows on purpose. By hand:
 *   NODE_OPTIONS="--import ./scripts/lib/leftovers.mjs" node scripts/<name>-check.mjs
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/** Each watched table, and the column that names a row */
export const WATCHED = { product: 'slug', atlas_entry: 'name', field_prospect: 'name' }

export const isCheck = path => /[/\\]scripts[/\\][^/\\]+-(check|cross-tenant|cross-tenant-routes)\.mjs$/.test(path ?? '')

/** The KEEP_ variables this check reads that are switched on */
export const keptBy = (source, env) => [...new Set(source.match(/\bKEEP_[A-Z_]+\b/g) ?? [])].filter(k => env[k] && env[k] !== '0')

/** What to say about rows that are there now and weren't before, both as id → words; null when there are none */
export function said(path, before, after) {
  const left = [...after].filter(([id]) => !before.has(id)).map(([, words]) => words)
  if (!left.length) return null
  return `\nFAIL ${path.split(/[/\\]/).pop()} left ${left.length} row${left.length === 1 ? '' : 's'} behind (#1290). `
    + `Delete what a check makes, in its finally, unless a KEEP_ variable of its own says otherwise.\n${left.map(w => `  ${w}`).join('\n')}`
}

const SQL = Object.entries(WATCHED).map(([table, name]) => `select '${table}', id::text, ${name} from ${table}`).join(' union all ')

// psql, not the app's driver: the second look happens as the process exits, where only a synchronous call can run
function rows() {
  const url = process.env.NUXT_DATABASE_URL
  let out
  try {
    out = execFileSync('psql', [...(url ? [url] : []), '-XtAF', '\t', '-c', SQL], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
  }
  catch (error) {
    // A database not migrated yet holds none of them
    if (/relation "\w+" does not exist/.test(String(error.stderr))) return new Map()
    return null
  }
  return new Map(out.split('\n').filter(Boolean).map((line) => {
    const [table, id, name] = line.split('\t')
    return [`${table} ${id}`, `${table} ${name} (${id})`]
  }))
}

// In CI a check nobody could look after must not pass as one that left nothing. psql's own
// words are never printed: they can name the database's address, password and all
function unlooked() {
  console.warn('[leftovers] not looked for: psql got no answer from the database, or the query failed (#1290)')
  if (process.env.CI) process.exitCode = process.exitCode || 1
}

function watch(path) {
  if (keptBy(readFileSync(path, 'utf8'), process.env).length) return
  const before = rows()
  process.on('exit', () => {
    const after = before && rows()
    if (!after) return unlooked()
    const words = said(path, before, after)
    if (!words) return
    console.error(words)
    process.exitCode = process.exitCode || 1
  })
}

if (isCheck(process.argv[1])) watch(process.argv[1])
