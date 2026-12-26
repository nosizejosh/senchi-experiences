#!/usr/bin/env node
/**
 * The one status a merge waits for: "All checks passed" (#881). The branch
 * rule on GitHub asks for this name, so one answer covers every check, and a
 * pull request that skips the smoke test (docs only) still gets one.
 *
 *   node scripts/merge-gate.mjs start     yellow, and whether only docs changed (smoke.yml's first job)
 *   node scripts/merge-gate.mjs finish    the answer, once everything is in (smoke.yml's last job)
 *   node scripts/merge-gate.mjs again     the answer again, after a check that can run by itself later: an
 *                                         edited description, a label taken off, a re-run (CI and the guards)
 *
 * Ready pull requests only: a draft gets no status, and the rule reads none as
 * "not yet". Needs GH_TOKEN, REPO, PR, SHA and RUN_URL; `again` also needs
 * SELF and RESULT, the job it runs in and how that job went so far.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const STATUS = 'All checks passed'

/** The same files CI and the smoke test have always left out (D68) */
export const docsOnly = files => files.length > 0 && files.every(f => f.startsWith('docs/') || f.endsWith('.md'))

/** The smoke test's groups, read from its workflow so a new one is waited for too */
export const smokeGroups = yml => yml.match(/^ +group: \[([^\]]+)\]/m)[1].split(',').map(g => g.trim())

/** Every check a pull request needs, by job name */
export const needed = (docs, groups) => ['docs-guard', 'migration-guard', ...(docs ? [] : ['build-and-test', 'build', ...groups.map(g => `smoke (${g})`)])]

/**
 * Goes by each check's newest run (its id only goes up). A skipped run is no
 * answer: a draft's, or the docs guard's when only a title changed. A
 * cancelled guard or CI run was replaced, so its answer is still to come; a
 * cancelled smoke group ran out of time or was stopped, and that is a no.
 * `self` is the job asking, which GitHub still calls unfinished.
 */
export function verdict({ docs, groups, runs, self }) {
  const bad = []
  const waiting = []
  for (const name of needed(docs, groups)) {
    const newest = runs.filter(r => r.name === name && r.conclusion !== 'skipped').sort((a, b) => b.id - a.id)[0]
    const result = self?.name === name ? self.result : newest?.status === 'completed' ? newest.conclusion : null
    if (result === 'success') continue
    if (!result || (result === 'cancelled' && !/^(build|smoke \(.*\))$/.test(name))) waiting.push(name)
    else bad.push(`${name} ${result}`)
  }
  if (bad.length) return { state: 'failure', why: `Not yet: ${bad.join(', ')}` }
  if (waiting.length) return { state: 'pending', why: `Waiting for ${waiting.join(', ')}` }
  return { state: 'success', why: docs ? 'Only docs changed; the guards passed' : 'Smoke test, CI and the guards passed' }
}

async function main() {
  const { GH_TOKEN, REPO, PR, SHA, RUN_URL, SELF, RESULT, GITHUB_OUTPUT, GITHUB_API_URL = 'https://api.github.com' } = process.env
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

  const docs = docsOnly((await all(`/pulls/${PR}/files`)).flatMap(f => [f.filename, ...(f.previous_filename ? [f.previous_filename] : [])]))
  if (how === 'start') {
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `docs=${docs}\n`)
    return say({ state: 'pending', why: docs ? 'Only docs changed: waiting for the guards' : 'The smoke test is running, about 25 minutes' })
  }
  const groups = smokeGroups(readFileSync('.github/workflows/smoke.yml', 'utf8'))
  const ask = async () => verdict({ docs, groups, runs: await all(`/commits/${SHA}/check-runs`, 'check_runs'), self: how === 'again' ? { name: SELF, result: RESULT } : undefined })
  let v = await ask()
  if (how === 'again') {
    // Still running: the smoke test's last job will answer, so nothing is said over it
    if (v.state !== 'pending') await say(v)
    else console.log(v.why)
    return
  }
  // CI and the guards are quicker than the smoke test; for docs only, the guards take about a minute
  for (let tries = 0; tries < 20 && v.state === 'pending'; tries++) {
    await new Promise(r => setTimeout(r, 15_000))
    v = await ask()
  }
  // Nothing after five minutes: say so rather than leave it yellow for good
  if (v.state === 'pending') v = { state: 'failure', why: `${v.why}, which never answered. Re-run this job` }
  await say(v)
  if (v.state !== 'success') process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
