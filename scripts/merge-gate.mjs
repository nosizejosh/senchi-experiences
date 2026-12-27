#!/usr/bin/env node
/**
 * The one status a merge waits for: "All checks passed" (#881). The branch
 * rule on GitHub asks for this name, so one answer covers every check, and a
 * pull request that skips the smoke test still gets one.
 *
 * The full smoke test runs once per merge chain (D423): on a pull request
 * labelled `smoke`, on release/* and hotfix/*, and at night on develop. Every
 * other ready pull request is answered for by CI and the guards.
 *
 *   node scripts/merge-gate.mjs start     yellow, and whether the smoke test runs (smoke.yml's first job)
 *   node scripts/merge-gate.mjs finish    the answer, once everything is in (smoke.yml's last job)
 *   node scripts/merge-gate.mjs again     the answer again, after a check that can run by itself later: an
 *                                         edited description, a label taken off, a re-run (CI and the guards)
 *   node scripts/merge-gate.mjs nightly   whether develop has code no smoke test has passed (smoke.yml, at night)
 *   node scripts/merge-gate.mjs morning   a red night opens an issue, or adds to the one that is open
 *
 * Ready pull requests only: a draft gets no status, and the rule reads none as
 * "not yet". Needs GH_TOKEN, REPO, PR, SHA and RUN_URL; `again` also needs
 * SELF and RESULT, the job it runs in and how that job went so far. The two at
 * night need GH_TOKEN, REPO, RUN_URL and the checkout's history.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const STATUS = 'All checks passed'

/** The same files CI and the smoke test have always left out (D68) */
export const docsOnly = files => files.length > 0 && files.every(f => f.startsWith('docs/') || f.endsWith('.md'))

/** The smoke test's groups, read from its workflow so a new one is waited for too */
export const smokeGroups = yml => yml.match(/^ +group: \[([^\]]+)\]/m)[1].split(',').map(g => g.trim())

/** Whether a pull request asks for the full smoke test (D423): its label, or a release or an urgent fix on its way to master */
export const SMOKE_LABEL = 'smoke'
export const wantsSmoke = ({ labels, head, base }) => labels.includes(SMOKE_LABEL) || base === 'master' || /^(release|hotfix)\//.test(head)

const smokeJobs = groups => ['build', ...groups.map(g => `smoke (${g})`)]

/** Every check a pull request needs, by job name */
export const needed = (docs, groups, smoke = true) => ['docs-guard', 'migration-guard', ...(docs ? [] : ['build-and-test', ...(smoke ? smokeJobs(groups) : [])])]

/** A check's newest run (its id only goes up) that gave an answer or will */
const newestRun = (runs, name) => runs.filter(r => r.name === name && r.conclusion !== 'skipped').sort((a, b) => b.id - a.id)[0]

/**
 * Goes by each check's newest run. A skipped run is no answer: a draft's, or
 * the docs guard's when only a title changed. A cancelled guard or CI run was
 * replaced, so its answer is still to come; a cancelled smoke group ran out of
 * time or was stopped, and that is a no. `self` is the job asking, which
 * GitHub still calls unfinished. `waiting` names the checks still to answer.
 *
 * Without `smoke` nobody asked for the smoke test, so it isn't waited for. One
 * that failed on this very commit still counts: taking the label off is no way
 * past a red check.
 */
export function verdict({ docs, smoke = true, groups, runs, self }) {
  const bad = []
  const waiting = []
  for (const name of needed(docs, groups, smoke)) {
    const newest = newestRun(runs, name)
    const result = self?.name === name ? self.result : newest?.status === 'completed' ? newest.conclusion : null
    if (result === 'success') continue
    if (!result || (result === 'cancelled' && !/^(build|smoke \(.*\))$/.test(name))) waiting.push(name)
    else bad.push(`${name} ${result}`)
  }
  if (!smoke && !docs) {
    for (const name of smokeJobs(groups)) {
      const newest = newestRun(runs, name)
      if (['failure', 'timed_out'].includes(newest?.conclusion)) bad.push(`${name} ${newest.conclusion}`)
    }
  }
  if (bad.length) return { state: 'failure', why: `Not yet: ${bad.join(', ')}`, waiting }
  if (waiting.length) return { state: 'pending', why: `Waiting for ${waiting.join(', ')}`, waiting }
  return { state: 'success', why: docs ? 'Only docs changed; the guards passed' : smoke ? 'Smoke test, CI and the guards passed' : `CI and the guards passed; the smoke test runs on the chain (label ${SMOKE_LABEL}) and at night`, waiting }
}

/** Whether every smoke group's newest run on a commit passed */
export const smokePassed = (groups, runs) => smokeJobs(groups).every(name => newestRun(runs, name)?.conclusion === 'success')
/** Whether every smoke group has answered on a commit, however it went */
export const smokeAnswered = (groups, runs) => smokeJobs(groups).every(name => newestRun(runs, name)?.status === 'completed')

/**
 * Whether tonight's run has anything to test (D423): a full run is about 130
 * billed minutes. `commits` is develop's own line, newest first, each with the
 * branch it merged and whether the merge left exactly that branch's code (a
 * chain's top does: its smoke test was on the same files). `changed(sha)`
 * names the files changed since a commit.
 */
export async function nightly({ commits, groups, runsOf, changed }) {
  if (smokeAnswered(groups, await runsOf(commits[0].sha))) return { run: false, why: 'develop hasn\'t changed since its last run' }
  for (const c of commits) {
    if (!smokePassed(groups, await runsOf(c.sha)) && !(c.same && smokePassed(groups, await runsOf(c.branch)))) continue
    const files = c === commits[0] ? [] : changed(c.sha)
    if (!files.length) return { run: false, why: `the smoke test passed on this code (${c.sha.slice(0, 8)})` }
    return docsOnly(files) ? { run: false, why: `only docs changed since it passed (${c.sha.slice(0, 8)})` } : { run: true, why: `${files.length} files changed since it passed (${c.sha.slice(0, 8)})` }
  }
  return { run: true, why: `no smoke test has passed in the last ${commits.length} merges` }
}

async function main() {
  const { GH_TOKEN, REPO, PR, SHA, RUN_URL, SELF, RESULT, GITHUB_OUTPUT, GITHUB_API_URL = 'https://api.github.com' } = process.env
  const how = process.argv[2]
  const api = async (path, init) => {
    const r = await fetch(`${GITHUB_API_URL}/repos/${REPO}${path}`, { ...init, headers: { 'authorization': `Bearer ${GH_TOKEN}`, 'accept': 'application/vnd.github+json', 'content-type': 'application/json' } })
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
    return r.json()
  }
  const all = async (path, key) => {
    const out = []
    for (let page = 1; ; page++) {
      const r = await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)
      const got = key ? r[key] : r
      out.push(...got)
      if (got.length < 100) return out
    }
  }
  const output = (name, value) => GITHUB_OUTPUT && appendFileSync(GITHUB_OUTPUT, `${name}=${value}\n`)
  const groups = smokeGroups(readFileSync('.github/workflows/smoke.yml', 'utf8'))
  const runsOf = sha => all(`/commits/${sha}/check-runs`, 'check_runs')
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()

  if (how === 'nightly') {
    const commits = git('log', '--first-parent', '-30', '--format=%H %T %P').split('\n').map((l) => {
      const [sha, tree, , branch] = l.split(' ')
      return { sha, branch, same: Boolean(branch) && git('rev-parse', `${branch}^{tree}`) === tree }
    })
    const { run, why } = await nightly({ commits, groups, runsOf, changed: sha => git('diff', '--name-only', sha, 'HEAD').split('\n').filter(Boolean) })
    output('smoke', run)
    console.log(`${run ? 'The smoke test runs' : 'Nothing to test tonight'}: ${why}`)
    return
  }
  if (how === 'morning') {
    const sha = git('rev-parse', 'HEAD')
    const runs = await runsOf(sha)
    const failed = smokeJobs(groups).filter(name => newestRun(runs, name)?.conclusion !== 'success')
    if (!failed.length) return console.log('The nightly smoke test passed')
    const title = 'The nightly smoke test failed on develop'
    const body = `On ${sha.slice(0, 8)}: ${failed.join(', ')}. ${RUN_URL}\n\nThe last merges, newest first:\n${git('log', '--first-parent', '-10', '--format=- %h %s').replaceAll('@', '')}`
    const open = (await all('/issues?state=open&labels=bug')).find(i => i.title === title && !i.pull_request)
    const made = await api(open ? `/issues/${open.number}/comments` : '/issues', { method: 'POST', body: JSON.stringify(open ? { body } : { title, body, labels: ['bug'] }) })
    console.log(`${failed.join(', ')} didn't pass: ${made.html_url}`)
    return
  }

  const say = async ({ state, why }) => {
    await api(`/statuses/${SHA}`, { method: 'POST', body: JSON.stringify({ state, description: why.slice(0, 140), context: STATUS, target_url: RUN_URL }) })
    console.log(`${STATUS}: ${state}. ${why}`)
  }
  // Read now, not from the event: CI may have started while it was a draft, or before the label
  const pr = await api(`/pulls/${PR}`)
  if (pr.draft) return console.log('A draft gets no status')
  const docs = docsOnly((await all(`/pulls/${PR}/files`)).flatMap(f => [f.filename, ...(f.previous_filename ? [f.previous_filename] : [])]))
  const smoke = !docs && wantsSmoke({ labels: pr.labels.map(l => l.name), head: pr.head.ref, base: pr.base.ref })
  if (how === 'start') {
    output('smoke', smoke)
    return say({ state: 'pending', why: smoke ? 'The smoke test is running, about 25 minutes' : docs ? 'Only docs changed: waiting for the guards' : 'Waiting for CI and the guards' })
  }
  const ask = async () => verdict({ docs, smoke, groups, runs: await runsOf(SHA), self: how === 'again' ? { name: SELF, result: RESULT } : undefined })
  const askAfter = async (seconds) => {
    await new Promise(r => setTimeout(r, seconds * 1000))
    return ask()
  }
  const only = (v, names) => v.state === 'pending' && v.waiting.every(w => names.includes(w))
  let v = await ask()
  if (how === 'again') {
    // CI is the slowest of the three. With only a guard to come it waits, so that one of them answers for all
    for (let tries = 0; tries < 12 && SELF === 'build-and-test' && only(v, ['docs-guard', 'migration-guard']); tries++) v = await askAfter(10)
    // Still running: the last to finish will answer, so nothing is said over it
    if (v.state !== 'pending') await say(v)
    else console.log(v.why)
    return
  }
  // CI and the guards are quicker than the smoke test; without it, CI answers when it is done
  for (let tries = 0; tries < 20 && v.state === 'pending' && (smoke || !only(v, ['build-and-test'])); tries++) v = await askAfter(15)
  if (!smoke && only(v, ['build-and-test'])) return console.log(`${v.why}, which answers when it is done`)
  // Nothing after five minutes: say so rather than leave it yellow for good
  if (v.state === 'pending') v = { state: 'failure', why: `${v.why}, which never answered. Re-run this job` }
  await say(v)
  if (v.state !== 'success') process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
