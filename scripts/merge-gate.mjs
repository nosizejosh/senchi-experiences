#!/usr/bin/env node
/**
 * The one status a merge waits for: "All checks passed" (#881, D357). GitHub's
 * minutes are a fixed allowance (D522, #1395), so what it asks depends on the
 * pull request, and it says what it asked in the log and in the status:
 *
 *   any pull request       the docs guard's pass (the migration guard is a step of the same job), and a Proof
 *                          that shows `node scripts/ready.mjs <its number>` green
 *   a tip (label `tip`)    that, and CI, which has the guards in it
 *   the label `smoke`      that, and the full smoke test
 *   release/*, hotfix/*    CI and the full smoke test, which run all that ready.mjs does
 *   only docs changed      the guards alone (D68)
 *   Dependabot's           CI, so it needs the label: nobody ran anything on it here
 *
 *   node scripts/merge-gate.mjs start     yellow, and whether only docs changed (CI's first step)
 *   node scripts/merge-gate.mjs again     the answer, as the guards or CI end
 *   node scripts/merge-gate.mjs finish    the answer, once the full test is in (smoke.yml's last job)
 *
 * Ready pull requests only: a draft gets no status, and none means "not yet".
 * Needs GH_TOKEN, REPO, PR, SHA and RUN_URL; `again` also needs SELF and
 * RESULT, the job it runs in and how that job went so far.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { fields, isDependabot, isDocsOnly, PROOF_LABELS, section } from './pr-guard.mjs'

export const STATUS = 'All checks passed'

/** The smoke test's groups, read from its workflow so a new one is waited for too */
export const smokeGroups = yml => yml.match(/^ +group: \[([^\]]+)\]/m)[1].split(',').map(g => g.trim())

export const TIP_LABEL = 'tip'
export const SMOKE_LABEL = 'smoke'
const has = (pr, label) => pr.labels.some(l => l.name === label)
export const isRelease = pr => /^(release|hotfix)\//.test(pr.head.ref)
/** The same questions as the `if` of each workflow's first job (merge-gate.test.ts holds the two together) */
export const asksForSmoke = pr => isRelease(pr) || has(pr, SMOKE_LABEL)
export const asksForCi = pr => asksForSmoke(pr) || has(pr, TIP_LABEL)

/** What ready.mjs prints for Proof when it is green (merge-gate.test.ts reads the words from that script) */
const READY_LINES = [
  ['the unit suite', /\bTest Files [\d,]+ passed\b.*?\bTests [\d,]+ passed\b/i],
  ['lint', /\b0 (errors|problems)\b/],
  ['db:generate', /\bno schema changes\b/i],
  ['the migration guard', /\bmigration guard: (no migration changes|\d+ new or changed migrations?, no destructive statement|destructive statement in [^`]+ allowed by)/],
  ['the secret scan', /\bsecret scan of this branch's commits: none found\b/],
  ['the types', /\btype errors, ceiling \d/],
  ['the docs guard', /\bdocs guard:? passed\b/i],
  ['the trial merge', /\btrial merge with \S+ no clashes\b/i]
]

const commandsRun = body => fields(section(body, 'Proof') ?? '', PROOF_LABELS).labels[PROOF_LABELS[0]] ?? ''

/**
 * What Proof lacks of a green `node scripts/ready.mjs <number>`: [] when it is
 * all there. Only "Commands run" is read: Red first holds failures on purpose.
 * `most` is how many lint warnings package.json allows: over it lint fails with 0 errors.
 */
export function readyMissing(body, number, most = Infinity) {
  const ran = commandsRun(body)
  if (!new RegExp(`node scripts/ready\\.mjs #?${number}\\b`).test(ran)) return ['the command']
  const warnings = Number(ran.match(/\b0 errors, (\d+) warnings?\b/)?.[1] ?? 0)
  return READY_LINES.filter(([name, green]) => !green.test(ran) || (name === 'lint' && warnings > most)).map(([name]) => name)
}

/**
 * The commit ready.mjs says it ran on, when it isn't the one being answered for.
 * Said, not refused (D522): a chain's merges move every branch after its chat ran it.
 */
export function ranOnAnother(body, sha) {
  const on = commandsRun(body).match(/node scripts\/ready\.mjs #?\d+`? on `?([0-9a-f]{7,40})\b/)?.[1]
  return on && !sha.startsWith(on) ? on : null
}

const smokeJobs = groups => ['build', ...groups.map(g => `smoke (${g})`)]

/** Every check a pull request needs, by job name. CI holds the guards, so one that asks for CI has no guards job */
export const needed = ({ ci, smoke, groups }) => [ci ? 'build-and-test' : 'docs-guard', ...(smoke ? smokeJobs(groups) : [])]

/**
 * Goes by each check's newest run (its id only goes up). A skipped run is no
 * answer. A cancelled guard or CI run was replaced, so its answer is still to
 * come; a cancelled smoke group ran out of time or was stopped, and that is a
 * no. `self` is the job asking, which GitHub still calls unfinished.
 *
 * What has started on this commit counts whether or not it is still asked for,
 * so taking a label off never hides a failure (#1134). A build that was
 * cancelled tested nothing, and GitHub says that of one that never began too.
 *
 * `missing` is what Proof lacks (readyMissing); `label`: it needs CI and nothing has asked for it.
 */
export function verdict({ docs = false, ci = false, smoke = false, label = false, missing = [], older = null, number, groups, runs, self }) {
  const began = names => runs.some(r => names.includes(r.name) && !['skipped', 'cancelled'].includes(r.conclusion))
  const full = !docs && (smoke || began(smokeJobs(groups)))
  const names = needed({ ci, smoke: full, groups })
  if (!ci && began(['build-and-test'])) names.push('build-and-test')
  const bad = []
  const waiting = []
  for (const name of names) {
    const newest = runs.filter(r => r.name === name && r.conclusion !== 'skipped').sort((a, b) => b.id - a.id)[0]
    const result = self?.name === name ? self.result : newest?.status === 'completed' ? newest.conclusion : null
    if (result === 'success') continue
    if (!result || (result === 'cancelled' && !/^(build|smoke \(.*\))$/.test(name))) waiting.push(name)
    else bad.push(`${name} ${result}`)
  }
  if (label) bad.push(`it needs CI: add the label ${TIP_LABEL}`)
  if (missing.length) bad.push(`Proof must show \`node scripts/ready.mjs ${number}\` green (not there: ${missing.join(', ')})`)
  if (bad.length) return { state: 'failure', why: `Not yet: ${bad.join('; ')}` }
  if (waiting.length) return { state: 'pending', why: `Waiting for ${waiting.join(', ')}` }
  return { state: 'success', why: full ? 'The smoke test, CI and the guards passed' : names.includes('build-and-test') ? 'CI and the guards passed' : docs ? 'Only docs changed; the guards passed' : `The guards passed, and Proof shows ready.mjs green${older ? `, run on an older commit (${older})` : ''}` }
}

/** What is asked of this pull request, in words, for the log */
export function asked({ docs, ci, smoke, proof }) {
  const list = [ci ? 'CI, with the guards in it' : 'the docs guard', ...(smoke && !docs ? ['the full smoke test'] : []), ...(proof ? ['a Proof that shows `node scripts/ready.mjs` green, its lines pasted as it prints them'] : [])]
  return `Asked of this pull request (D522): ${list.join('; ')}`
}

async function main() {
  const { GH_TOKEN, REPO, PR, SHA, RUN_URL, SELF, RESULT, GITHUB_OUTPUT, GITHUB_API_URL = 'https://api.github.com', GATE_PAUSE_MS } = process.env
  const how = process.argv[2]
  if (!['start', 'again', 'finish'].includes(how)) throw new Error('Usage: node scripts/merge-gate.mjs start | again | finish')
  const api = async (path, init) => {
    const r = await fetch(`${GITHUB_API_URL}/repos/${REPO}${path}`, { ...init, headers: { 'authorization': `Bearer ${GH_TOKEN}`, 'accept': 'application/vnd.github+json', 'content-type': 'application/json' } })
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
    return r.json()
  }
  const say = async ({ state, why }) => {
    await api(`/statuses/${SHA}`, { method: 'POST', body: JSON.stringify({ state, description: why.length > 140 ? `${why.slice(0, 139)}…` : why, context: STATUS, target_url: RUN_URL }) })
    console.log(`${state === 'failure' ? '::error::' : ''}${STATUS}: ${state}. ${why}`)
  }
  const all = async (path, key) => {
    const out = []
    for (let page = 1; ; page++) {
      const r = await api(`${path}?per_page=100&page=${page}`)
      const got = key ? r[key] : r
      out.push(...got)
      if (got.length < 100) return out
    }
  }

  // As it is now, not as the event had it: a label, a draft or the description can change while a check runs
  const pull = () => api(`/pulls/${PR}`)
  const first = await pull()
  const docs = isDocsOnly((await all(`/pulls/${PR}/files`)).flatMap(f => [f.filename, ...(f.previous_filename ? [f.previous_filename] : [])]))
  if (how === 'start') {
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `docs=${docs}\n`)
    if (first.draft) return console.log('A draft: no status')
    return say({ state: 'pending', why: asksForSmoke(first) && !docs ? 'CI and the full smoke test are running, about 25 minutes' : 'CI is running, about 7 minutes' })
  }

  const groups = smokeGroups(readFileSync('.github/workflows/smoke.yml', 'utf8'))
  const most = Number(JSON.parse(readFileSync('package.json', 'utf8')).scripts.lint.match(/--max-warnings (\d+)/)[1])
  const ask = async () => {
    const pr = await pull()
    if (pr.draft) return null
    const dependabot = isDependabot({ author: pr.user.login, head: pr.head.ref })
    const proof = !docs && !dependabot && !isRelease(pr)
    const what = { docs, ci: asksForCi(pr), smoke: asksForSmoke(pr) }
    return { asked: asked({ ...what, proof }), ...verdict({ ...what, label: dependabot && !docs && !what.ci, missing: proof ? readyMissing(pr.body, pr.number, most) : [], older: proof ? ranOnAnother(pr.body, SHA) : null, number: pr.number, groups, runs: await all(`/commits/${SHA}/check-runs`, 'check_runs'), self: how === 'again' ? { name: SELF, result: RESULT } : undefined }) }
  }
  let v = await ask()
  if (!v) return console.log('A draft: no status')
  console.log(v.asked)
  if (how === 'again') {
    // Something else is still going, and answers when it ends: nothing is said over it
    if (v.state !== 'pending') await say(v)
    else console.log(v.why)
    return
  }
  // CI is quicker than the smoke test
  for (let tries = 0; tries < 30 && v?.state === 'pending'; tries++) {
    await new Promise(r => setTimeout(r, Number(GATE_PAUSE_MS ?? 10_000)))
    v = await ask()
  }
  if (!v) return console.log('A draft: no status')
  // Nothing after five minutes: say so rather than leave it yellow for good
  if (v.state === 'pending') v = { state: 'failure', why: `${v.why}, which never answered. Re-run this job` }
  await say(v)
  if (v.state !== 'success') process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
