#!/usr/bin/env node
/**
 * One command before a pull request is marked ready (#964, D86). Each thing
 * here was once found by CI instead, or by nobody:
 *
 * - the whole unit suite and lint, never one file, without the smoke test's
 *   settings (#907 was called ready on its own test file, merged red, and
 *   every open pull request then failed);
 * - the types, as CI counts them (#1138 was marked ready over the ceiling, and
 *   a merge without a clash left it importing a function that had moved);
 * - `db:generate` finds nothing to write (two branches each adding a
 *   migration can leave the newest snapshot without one of the columns);
 * - a secret in any of the branch's commits, and new code patterns or flawed
 *   dependencies to look at (#1115, scripts/security-scan.mjs);
 * - the docs guard, on the pull request's own description;
 * - the migration guard's search for destructive statements (#1376 was marked
 *   ready and went red on a word in its migration);
 * - a trial merge with its base and with every other open pull request
 *   (#897, #913 and #955 clashed, seen only after CI had run on each).
 *
 * It prints the lines Proof needs. A clash with another open pull request is
 * listed and doesn't fail: one of the two has to merge first.
 *
 * Usage, on the pull request's branch with everything pushed:
 *   node scripts/ready.mjs <pull request number>
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { inBranch, verdict } from './migration-destructive-guard.mjs'
import { readyLines, scan } from './security-scan.mjs'

const MIGRATIONS = 'supabase/migrations'

/** `env` without the app's settings or anything the smoke test's workflow sets: the unit tests must not lean on them */
export function plainEnv(env, set) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('NUXT_') && !set.includes(k)))
}

/** The clashing files in `git merge-tree --write-tree --name-only --no-messages`: a tree, then one name a line */
export function clashes(output) {
  return String(output).split(/\r?\n/).slice(1).filter(Boolean)
}

/** Vitest's two totals, and what failed */
export function testLines(output) {
  const lines = stripVTControlCharacters(String(output)).split(/\r?\n/)
  return {
    totals: lines.filter(l => /^\s*(Test Files|Tests)\s+\d/.test(l)).map(l => l.trim().replace(/\s+/g, ' ')),
    failed: lines.filter(l => /^\s*(FAIL\s|AssertionError|Error:|[+-]\s{2,}\S)/.test(l)).slice(0, 30)
  }
}

/**
 * What `type-slips.mjs` said: its count, and when it fails, the errors in the
 * files this branch changed. Every other one was there before; with none in a
 * changed file, a merge moved something, so all of them are worth a look.
 */
export function typeLines(output, changed) {
  const lines = String(output).split(/\r?\n/)
  const errors = lines.filter(l => /^\s*(FAIL )?\S.*:\d+ TS\d+ /.test(l)).map(l => l.trim().replace(/^FAIL /, ''))
  const mine = errors.filter(e => changed.some(f => e.startsWith(`${f}:`)))
  return {
    total: lines.map(l => l.match(/^(?:FAIL )?(\d+ type errors, (?:over the ceiling of|ceiling) \d+)/)?.[1]).find(Boolean) ?? 'names or sums that can\'t work',
    errors: [...new Set(mine.length ? mine : errors)].slice(0, 30)
  }
}

/**
 * The description with the command's own lines under "Commands run": the guard
 * wants result lines there, and these are the ones about to be pasted in
 */
export function withLines(body, lines) {
  return String(body).replace(/^- Commands run, with their result lines:[^\r\n]*/m, label => [label, ...lines].join('\n'))
}

/**
 * A migration this branch adds with a number below the base's newest: db:generate
 * reads the highest file as the newest, so it fails until the chain renumbers it (#1133)
 */
export function behindNewest(added, onBase) {
  const numbers = files => files.map(f => f.match(/(?:^|\/)(\d{4})_[^/]*\.sql$/)?.[1]).filter(Boolean).sort()
  const mine = numbers(added)[0]
  const newest = numbers(onBase).at(-1)
  return mine && newest && mine < newest ? `migration ${mine} is below the base's newest, ${newest}: leave the pull request a draft until the chain has renumbered it` : ''
}

function run(cmd, args, opts = {}) {
  // npm and gh are .cmd files on Windows, which need a shell
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' && cmd === 'npm', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  if (r.error) throw r.error
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`, stdout: r.stdout ?? '' }
}
const git = (...args) => {
  const r = run('git', args)
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.out.slice(0, 300)}`)
  return r.stdout.trim()
}

async function main(number) {
  const { parse } = await import('yaml')
  const workflow = parse(readFileSync('.github/workflows/smoke.yml', 'utf8'))
  const env = plainEnv(process.env, Object.keys({ ...workflow.env, ...workflow.jobs.smoke.env }))
  const repo = git('remote', 'get-url', 'origin').match(/([^/:]+\/[^/]+?)(?:\.git)?\/?$/)[1]
  const api = (path) => {
    const r = run('gh', ['api', `repos/${repo}/${path}`])
    if (r.status !== 0) throw new Error(`GitHub: ${r.out.slice(0, 300)}`)
    return JSON.parse(r.stdout)
  }

  const pr = api(`pulls/${number}`)
  const head = git('rev-parse', 'HEAD')
  if (head !== pr.head.sha) throw new Error(`This checkout is at ${head.slice(0, 8)} and #${number} at ${pr.head.sha.slice(0, 8)}: push, or check out ${pr.head.ref}`)
  if (git('status', '--porcelain', '--untracked-files=no') || git('status', '--porcelain', MIGRATIONS)) throw new Error('There are changes that aren\'t committed: what is checked must be what was pushed')

  const proof = []
  const failures = []
  const note = (ok, line, more = []) => {
    proof.push(`  - ${line}`)
    if (!ok) failures.push(line, ...more)
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`)
    for (const m of ok ? [] : more) console.log(`     ${m}`)
  }

  console.log('The whole unit suite, lint, types, db:generate, the migration guard\'s search, the security scans, the docs guard and the trial merges. A few minutes.')
  const t = run('npm', ['run', 'test:run'], { env })
  const { totals, failed } = testLines(t.out)
  note(t.status === 0, `\`npm run test:run\`: ${totals.join(', ') || 'no totals: it didn\'t run'}`, failed)

  const l = run('npm', ['run', 'lint'], { env })
  const summary = stripVTControlCharacters(l.out).match(/\d+ problems? \([^)]*\)/)?.[0] ?? (l.status === 0 ? '0 problems' : 'it failed')
  note(l.status === 0, `\`npm run lint\`: ${summary}`, l.status === 0 ? [] : stripVTControlCharacters(l.out).trim().split(/\r?\n/).slice(-15))

  const base = pr.base.ref
  git('fetch', '-q', 'origin', base)

  const g = run('npm', ['run', 'db:generate'], { env, timeout: 120_000 })
  const written = git('status', '--porcelain', MIGRATIONS)
  if (written) {
    git('checkout', '-q', '--', MIGRATIONS)
    git('clean', '-fdq', '--', MIGRATIONS)
  }
  const none = g.status === 0 && !written && /No schema changes/.test(g.out)
  const behind = none ? '' : behindNewest(git('diff', '--name-only', '--diff-filter=A', `origin/${base}...HEAD`, '--', MIGRATIONS).split('\n'), git('ls-tree', '--name-only', `origin/${base}`, `${MIGRATIONS}/`).split('\n'))
  note(none, `\`npm run db:generate\`: ${none ? 'No schema changes' : behind || 'the schema and the newest snapshot differ (undone again here)'}`, none ? [] : [...written.split('\n').filter(Boolean), ...g.out.trim().split(/\r?\n/).slice(-8)])

  const destructive = verdict(inBranch(`origin/${base}`, 'HEAD'), pr.labels.some(x => x.name === 'destructive-migration-approved'))
  note(destructive.ok, destructive.line, destructive.more)

  for (const { ok, line, more } of readyLines(scan({ since: `origin/${base}` }))) note(ok, line, more)


  // Nuxt's own list of names first: one from before a merge calls a new name unknown, or an old one known
  const p = run('npx', ['--no-install', 'nuxt', 'prepare'], { env, shell: process.platform === 'win32' })
  const y = p.status === 0 ? run('node', ['scripts/type-slips.mjs'], { env }) : p
  const types = typeLines(y.out, git('diff', '--name-only', `origin/${base}...HEAD`).split('\n'))
  note(y.status === 0, `\`node scripts/type-slips.mjs\`: ${p.status !== 0 ? 'nuxt prepare failed' : y.status === 2 ? 'vue-tsc didn\'t run' : types.total}`, types.errors.length ? types.errors : stripVTControlCharacters(y.out).trim().split(/\r?\n/).slice(-8))

  const dir = mkdtempSync(join(tmpdir(), 'ready-'))
  try {
    writeFileSync(join(dir, 'body.md'), withLines(pr.body ?? '', proof))
    const d = run('node', ['scripts/pr-guard.mjs', '--body-file', join(dir, 'body.md'), '--base-sha', `origin/${base}`, '--base', base, '--head', pr.head.ref, '--author', pr.user.login], { env: { ...env, PR_LABELS: JSON.stringify(pr.labels.map(x => x.name)) } })
    note(d.status === 0, `docs guard: ${d.status === 0 ? 'passed' : 'failed'}`, d.out.split(/\r?\n/).filter(x => x.startsWith('::error::')).map(x => x.slice(9)))
  }
  finally {
    rmSync(dir, { recursive: true, force: true })
  }

  const merge = (a, b) => {
    const r = run('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', a, b])
    // 0 merged, 1 clashed; anything else is no merge at all, as in a clone too shallow to find where they parted
    if (r.status > 1) throw new Error(`git couldn't try a merge (\`git fetch --unshallow\` if the clone is shallow): ${r.out.slice(0, 200)}`)
    return r.status === 0 ? [] : clashes(r.stdout)
  }
  const withBase = merge('HEAD', `origin/${base}`)
  note(withBase.length === 0, `trial merge with ${base}: ${withBase.length ? `clashes in ${withBase.join(', ')}` : 'no clashes'}`)

  const others = api('pulls?state=open&per_page=100').filter(o => o.number !== Number(number) && o.base.ref === base)
  const found = []
  for (const o of others) {
    git('fetch', '-q', 'origin', `pull/${o.number}/head`)
    // What it clashes with on its own, or what this one already clashes with, isn't between the two
    const already = [...withBase, ...merge(`origin/${base}`, o.head.sha)]
    const files = merge('HEAD', o.head.sha).filter(f => !already.includes(f))
    if (files.length) found.push(`#${o.number} (${files.join(', ')})`)
  }
  note(true, `trial merge with the ${others.length} other open pull requests: ${found.length ? `clashes with ${found.join('; ')}` : 'no clashes'}`)

  console.log(`\nFor Proof, under "Commands run, with their result lines":\n- Commands run, with their result lines: \`node scripts/ready.mjs ${number}\` on ${head.slice(0, 8)}\n${proof.join('\n')}`)
  if (failures.length) {
    console.log('\nNot ready.')
    process.exit(1)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const number = process.argv[2]
  if (!/^\d+$/.test(number ?? '')) {
    console.error('Usage: node scripts/ready.mjs <pull request number>')
    process.exit(2)
  }
  await main(number).catch((e) => {
    console.error(`FAIL ${e.message}`)
    process.exit(1)
  })
}
