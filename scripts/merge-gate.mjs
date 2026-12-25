#!/usr/bin/env node
/**
 * The one status a merge waits for: "All checks passed" (#881). The branch
 * rule on GitHub asks for this name, so one answer covers every check, and a
 * pull request that skips the smoke test (docs only) still gets one.
 *
 *   node scripts/merge-gate.mjs start     "pending", and whether only docs changed
 *   node scripts/merge-gate.mjs finish    the answer, from the smoke test and the other workflows' checks
 *
 * Run by .github/workflows/smoke.yml on ready pull requests only. A draft gets
 * no status, and the rule reads none as "not yet". Needs GH_TOKEN, REPO,
 * PR, SHA and RUN_URL; `finish` also needs SMOKE, the smoke jobs' results.
 */
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const STATUS = 'All checks passed'

/** The same files CI and the smoke test have always left out (D68) */
export const docsOnly = files => files.length > 0 && files.every(f => f.startsWith('docs/') || f.endsWith('.md'))

/** The checks of the other workflows, by job name. CI doesn't run when only docs changed */
export const others = docs => ['docs-guard', 'migration-guard', ...(docs ? [] : ['build-and-test'])]

/**
 * Each check's newest run that gave an answer: a push or an edited description
 * cancels the run before it, and editing a title skips the docs guard.
 * Returns `{ state, why }`: pending while any is still to come.
 */
export function verdict({ docs, smoke, runs }) {
  const bad = []
  const waiting = []
  if (!docs) for (const [job, result] of Object.entries(smoke)) if (result !== 'success') bad.push(`${job} ${result}`)
  for (const name of others(docs)) {
    const newest = runs.filter(r => r.name === name && !['cancelled', 'skipped'].includes(r.conclusion)).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0]
    if (!newest || newest.status !== 'completed') waiting.push(name)
    else if (newest.conclusion !== 'success') bad.push(`${name} ${newest.conclusion}`)
  }
  if (bad.length) return { state: 'failure', why: `Not yet: ${bad.join(', ')}` }
  if (waiting.length) return { state: 'pending', why: `Waiting for ${waiting.join(', ')}` }
  return { state: 'success', why: docs ? 'Only docs changed; the guards passed' : 'Smoke test, CI and the guards passed' }
}

async function main() {
  const { GH_TOKEN, REPO, PR, SHA, RUN_URL, GITHUB_OUTPUT, GITHUB_API_URL = 'https://api.github.com' } = process.env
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
  if (process.argv[2] === 'start') {
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `docs=${docs}\n`)
    return say({ state: 'pending', why: docs ? 'Only docs changed: waiting for the guards' : 'The smoke test is running, about 25 minutes' })
  }
  const smoke = JSON.parse(process.env.SMOKE || '{}')
  // CI and the guards are quicker than the smoke test; for docs only, the guards take about a minute
  let v
  for (let tries = 0; tries < 20; tries++) {
    v = verdict({ docs, smoke, runs: await all(`/commits/${SHA}/check-runs`, 'check_runs') })
    if (v.state !== 'pending') break
    await new Promise(r => setTimeout(r, 15_000))
  }
  // Nothing after five minutes: say so rather than leave it yellow for good
  if (v.state === 'pending') v = { state: 'failure', why: `${v.why}, which never answered. Re-run this job` }
  await say(v)
  if (v.state !== 'success') process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
