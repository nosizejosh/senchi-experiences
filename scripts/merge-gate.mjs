#!/usr/bin/env node
/**
 * The one status a merge waits for: "All checks passed" (#881). The branch
 * rule on GitHub asks for this name, so one answer covers every check, and a
 * pull request that skips the smoke test still gets one: the full test runs
 * only where the label `smoke` asks for it, on release/* and on hotfix/*
 * (#1134, D423), and never for docs alone (D68).
 *
 *   node scripts/merge-gate.mjs start     whether the full test runs, and yellow until something answers (smoke.yml's first job)
 *   node scripts/merge-gate.mjs finish    the answer, once the full test is in (smoke.yml's last job)
 *   node scripts/merge-gate.mjs again     the answer from CI and each guard as it ends: the last of them gives it
 *                                         where there is no full test, and a later one (an edited description, a
 *                                         label taken off, a re-run) gives it again
 *
 * Ready pull requests only: a draft gets no status, and the rule reads none as
 * "not yet". Needs GH_TOKEN, REPO, PR, SHA and RUN_URL; `start` also takes
 * ACTION, what happened to the pull request, and `again` needs SELF and
 * RESULT, the job it runs in and how that job went so far.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const STATUS = 'All checks passed'

/** The same files CI and the smoke test have always left out (D68) */
export const docsOnly = files => files.length > 0 && files.every(f => f.startsWith('docs/') || f.endsWith('.md'))

/** The smoke test's groups, read from its workflow so a new one is waited for too */
export const smokeGroups = yml => yml.match(/^ +group: \[([^\]]+)\]/m)[1].split(',').map(g => g.trim())

export const SMOKE_LABEL = 'smoke'

/** Whether a pull request asks for the full smoke test (#1134, D423): the label, a release or an urgent fix */
export const asksForSmoke = pr => pr.labels.some(l => l.name === SMOKE_LABEL) || /^(release|hotfix)\//.test(pr.head.ref)

const smokeJobs = groups => ['build', ...groups.map(g => `smoke (${g})`)]

/** Every check a pull request needs, by job name */
export const needed = ({ docs, smoke, groups }) => ['docs-guard', 'migration-guard', ...(docs ? [] : ['build-and-test', ...(smoke ? smokeJobs(groups) : [])])]

/**
 * CI and the guards each ask as they end, and GitHub still calls the one asking
 * unfinished. Two that end in the same moment would each see the other going and
 * both stay silent, so the later in this order waits for the earlier: always one
 * of the two, never both.
 */
const ORDER = ['docs-guard', 'migration-guard', 'build-and-test']
export const waitsFor = (self, waiting) => waiting.length > 0 && waiting.every(n => ORDER.includes(n) && ORDER.indexOf(n) < ORDER.indexOf(self))

/**
 * Goes by each check's newest run (its id only goes up). A skipped run is no
 * answer: a draft's, or the docs guard's when only a title changed. A
 * cancelled guard or CI run was replaced, so its answer is still to come; a
 * cancelled smoke group ran out of time or was stopped, and that is a no.
 * `self` is the job asking, which GitHub still calls unfinished.
 *
 * A full test that has started on this commit counts whether or not it is still
 * asked for, so taking the label off never hides a group that failed (#1134). A
 * build that was cancelled tested nothing, and GitHub says that of one that
 * never began too, in a run that a newer event replaced.
 */
export function verdict({ docs, smoke, groups, runs, self }) {
  const bad = []
  const waiting = []
  const full = !docs && (smoke || runs.some(r => smokeJobs(groups).includes(r.name) && r.conclusion !== 'skipped' && !(r.name === 'build' && r.conclusion === 'cancelled')))
  for (const name of needed({ docs, smoke: full, groups })) {
    const newest = runs.filter(r => r.name === name && r.conclusion !== 'skipped').sort((a, b) => b.id - a.id)[0]
    const result = self?.name === name ? self.result : newest?.status === 'completed' ? newest.conclusion : null
    if (result === 'success') continue
    if (!result || (result === 'cancelled' && !/^(build|smoke \(.*\))$/.test(name))) waiting.push(name)
    else bad.push(`${name} ${result}`)
  }
  if (bad.length) return { state: 'failure', why: `Not yet: ${bad.join(', ')}` }
  if (waiting.length) return { state: 'pending', why: `Waiting for ${waiting.join(', ')}`, waiting }
  return { state: 'success', why: docs ? 'Only docs changed; the guards passed' : full ? 'Smoke test, CI and the guards passed' : `CI and the guards passed. The full smoke test runs with the label ${SMOKE_LABEL}, and at night` }
}

async function main() {
  const { GH_TOKEN, REPO, PR, SHA, RUN_URL, SELF, RESULT, ACTION, GITHUB_OUTPUT, GITHUB_API_URL = 'https://api.github.com', GATE_PAUSE_MS } = process.env
  const how = process.argv[2]
  const api = async (path, init) => {
    const r = await fetch(`${GITHUB_API_URL}/repos/${REPO}${path}`, { ...init, headers: { 'authorization': `Bearer ${GH_TOKEN}`, 'accept': 'application/vnd.github+json', 'content-type': 'application/json' } })
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
    return r.json()
  }
  const say = async ({ state, why }) => {
    await api(`/statuses/${SHA}`, { method: 'POST', body: JSON.stringify({ state, description: why.slice(0, 140), context: STATUS, target_url: RUN_URL }) })
    console.log(`${STATUS}: ${state}. ${why}`)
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

  const pause = () => new Promise(r => setTimeout(r, Number(GATE_PAUSE_MS ?? 10_000)))

  // As it is now, not as the event had it: a label or a draft can change while a check runs
  const pull = () => api(`/pulls/${PR}`)
  const pr = await pull()
  if (how === 'again' && pr.draft) return console.log('A draft: no status')
  const docs = docsOnly((await all(`/pulls/${PR}/files`)).flatMap(f => [f.filename, ...(f.previous_filename ? [f.previous_filename] : [])]))
  const groups = smokeGroups(readFileSync('.github/workflows/smoke.yml', 'utf8'))
  // The label is read each time, before the checks: put on while this waits, it must not find a green said over its yellow
  const ask = async () => verdict({ docs, smoke: asksForSmoke(await pull()), groups, runs: await all(`/commits/${SHA}/check-runs`, 'check_runs'), self: how === 'again' ? { name: SELF, result: RESULT } : undefined })

  if (how === 'start') {
    // A label coming off starts nothing, on a release either; it only changes what is asked for
    const run = !docs && asksForSmoke(pr) && ACTION !== 'unlabeled'
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `smoke=${run}\n`)
    if (run) return say({ state: 'pending', why: 'The smoke test is running, about 25 minutes' })
    let v = await ask()
    if (v.state === 'pending') await say(v)
    // CI or a guard may have answered a moment before that yellow went over it, and GitHub calls a job unfinished for some
    // seconds after its last step. So look again until any such job has ended; one that ends later answers for itself
    for (let tries = 0; tries < 4 && v.state === 'pending'; tries++) {
      await pause()
      v = await ask()
    }
    if (v.state !== 'pending') await say(v)
    return
  }
  let v = await ask()
  if (how === 'again') {
    for (let tries = 0; tries < 12 && v.state === 'pending' && waitsFor(SELF, v.waiting); tries++) {
      await pause()
      v = await ask()
    }
    // Something else is still going, and answers when it ends: nothing is said over it
    if (v.state !== 'pending') await say(v)
    else console.log(v.why)
    return
  }
  // CI and the guards are quicker than the smoke test
  for (let tries = 0; tries < 30 && v.state === 'pending'; tries++) {
    await pause()
    v = await ask()
  }
  // Nothing after five minutes: say so rather than leave it yellow for good
  if (v.state === 'pending') v = { state: 'failure', why: `${v.why}, which never answered. Re-run this job` }
  await say(v)
  if (v.state !== 'success') process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
