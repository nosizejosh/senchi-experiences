#!/usr/bin/env node
/**
 * Runs one step of the smoke test on this machine (#798), as
 * .github/workflows/smoke.yml has it, so nobody copies it out by hand:
 *
 *   node scripts/smoke-step.mjs --list                    every step, with its groups
 *   node scripts/smoke-step.mjs "Taxes as settings"       the step whose name has these words
 *   node scripts/smoke-step.mjs --print "Taxes as"        what would run, without running it
 *   node scripts/smoke-step.mjs --env > /tmp/smoke.env    the smoke test's env, as lines for a shell to source
 *
 * The step gets the smoke test's own env (test values only, never .env), then
 * its own. A variable set in this shell wins over the smoke test's, so
 * NUXT_DATABASE_URL can point at a second database, on this machine only:
 * steps make and delete rows. Their psql lines follow it (#1278): the PG*
 * variables are set from that address, whatever this shell had. FRESH_BUILD_SKIP is left out: it is right only
 * in CI, and here the stale-build guard (#442) should speak. It runs as GitHub runs it (bash -e), and ends with the step's own
 * exit code. The database and the server must be up first:
 * .claude/skills/verify/SKILL.md, part 1.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from 'yaml'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The groups a step's `if` names; none when it runs in all of them */
export const groupsIn = (cond) => {
  const one = /matrix\.group == '([^']+)'/.exec(cond ?? '')
  if (one) return [one[1]]
  const many = /fromJSON\('(\[[^\]]*\])'\), matrix\.group/.exec(cond ?? '')
  return many ? JSON.parse(many[1]) : []
}

/** Every step that runs a command, and the env the smoke job gives them all */
export function smokeSteps(yaml) {
  const doc = parse(yaml)
  const env = { ...doc.env, ...doc.jobs.smoke.env }
  delete env.FRESH_BUILD_SKIP
  const steps = doc.jobs.smoke.steps.filter(s => s.run).map(s => ({ name: s.name, groups: groupsIn(s.if), env: s.env ?? {}, run: s.run }))
  return { env, steps }
}

/** The smoke test's env as lines a shell can source (#1149). Test values only: they are in the workflow, in a public file */
export const exportLines = env => Object.entries(env).map(([k, v]) => `export ${k}='${String(v).replaceAll('\'', '\'\\\'\'')}'`)

/** The one step meant: its whole name, else the only one with these words in it */
export function findStep(steps, words) {
  const said = words.trim().toLowerCase()
  const exact = steps.filter(s => s.name.toLowerCase() === said)
  const found = exact.length ? exact : steps.filter(s => s.name.toLowerCase().includes(said))
  if (found.length === 1) return found[0]
  throw new Error(found.length ? `"${words}" is in ${found.length} steps; say more of the name:\n${found.map(s => `  ${s.name}`).join('\n')}` : `No smoke step has "${words}" in its name. See them all with --list.`)
}

/** What bash runs: the group filled in; anything else only GitHub knows is refused rather than run as an empty word */
export function commandOf(step, group = step.groups[0] ?? 'admin') {
  const run = step.run.replace(/\$\{\{\s*matrix\.group\s*\}\}/g, group)
  const left = /\$\{\{.*?\}\}/.exec(run) ?? /\$\{\{.*?\}\}/.exec(Object.values(step.env).join('\n'))
  if (left) throw new Error(`"${step.name}" uses ${left[0]}, which only GitHub can fill in.`)
  return run
}

/** Steps make and delete rows, so a database anywhere but here is refused; its address isn't printed */
export function checkDatabase(url) {
  let host = ''
  try { host = new URL(url).hostname }
  catch { /* not an address: refused below */ }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new Error('NUXT_DATABASE_URL in this shell is not a database on this machine. Smoke steps make and delete rows: unset it, or point it at localhost.')
}

/** The variables psql reads, from the address the app is given: a step's psql and its server then use one database (#1278) */
export function pgEnv(url) {
  const u = new URL(url)
  return { PGHOST: u.hostname.replace(/^\[|\]$/g, ''), PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)) }
}

function main(argv) {
  const { env, steps } = smokeSteps(readFileSync(join(root, '.github/workflows/smoke.yml'), 'utf8'))
  if (argv.includes('--env')) {
    console.log(exportLines(env).join('\n'))
    return 0
  }
  const words = argv.filter(a => !a.startsWith('--')).join(' ')
  if (argv.includes('--list') || !words) {
    for (const s of steps) console.log(`${(s.groups.join(', ') || 'every group').padEnd(18)} ${s.name}`)
    return words || argv.includes('--list') ? 0 : 2
  }
  const step = findStep(steps, words)
  const run = commandOf(step)
  if (argv.includes('--print')) {
    console.log(run)
    return 0
  }
  const all = { ...env, ...step.env, ...process.env }
  checkDatabase(all.NUXT_DATABASE_URL)
  Object.assign(all, pgEnv(all.NUXT_DATABASE_URL))
  console.log(`== ${step.name}`)
  const r = spawnSync('bash', ['-e', '-c', run], { cwd: root, stdio: 'inherit', env: all })
  if (r.error) throw r.error
  return r.status ?? 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  }
  catch (err) {
    console.error(err.message)
    process.exitCode = 2
  }
}
