#!/usr/bin/env node
/**
 * The nightly smoke test on develop (#1134, D423), run by smoke.yml. A full run
 * bills more than two hours of GitHub minutes, so a night whose code has passed
 * already is skipped.
 *
 *   node scripts/smoke-night.mjs code     prints the id of this checkout's code
 *   node scripts/smoke-night.mjs start    whether tonight runs (the gate job)
 *   node scripts/smoke-night.mjs finish   opens an issue when it didn't pass (the last job)
 *
 * The id is made from every file but the docs, so a night with only docs new is
 * the same code. A full run that passes, on a pull request or at night, leaves
 * an empty artifact named after its id. A pull request's run tests the branch as
 * merged into develop, so once a chain has merged, develop has the id its
 * labelled pull request passed with. GitHub keeps the artifact 90 days.
 *
 * Needs GH_TOKEN and REPO; `finish` also RUN_ID, RUN_URL and SHA.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { docsOnly } from './merge-gate.mjs'

export const TITLE = 'The nightly smoke test is red on develop'

/** One id for the code in `git ls-tree -r -z HEAD`: each file's mode, content and path, the docs left out */
export function codeId(tree) {
  const files = tree.split('\0').filter(l => l && !docsOnly([l.slice(l.indexOf('\t') + 1)]))
  if (!files.length) throw new Error('No code in this checkout')
  return createHash('sha256').update(files.join('\0')).digest('hex').slice(0, 20)
}

export const passedName = id => `smoke-passed-${id}`

/** The jobs that didn't pass, in words; a job GitHub stopped at its limit is "cancelled" */
export const notPassed = jobs => jobs.filter(j => j.status === 'completed' && !['success', 'skipped'].includes(j.conclusion)).map(j => `${j.name} (${j.conclusion})`)

async function main(how) {
  if (how === 'code') return console.log(codeId(execFileSync('git', ['ls-tree', '-r', '-z', 'HEAD'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })))
  const { GH_TOKEN, REPO, CODE, RUN_ID, RUN_URL, SHA, GITHUB_OUTPUT, GITHUB_API_URL = 'https://api.github.com' } = process.env
  const api = async (path, init) => {
    const r = await fetch(`${GITHUB_API_URL}/repos/${REPO}${path}`, { ...init, headers: { 'authorization': `Bearer ${GH_TOKEN}`, 'accept': 'application/vnd.github+json', 'content-type': 'application/json' } })
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
    return r.json()
  }

  if (how === 'start') {
    const { artifacts } = await api(`/actions/artifacts?name=${passedName(CODE)}&per_page=100`)
    const passed = artifacts.find(a => !a.expired)
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `smoke=${!passed}\n`)
    return console.log(passed ? `Skipped: this code (${CODE}) passed on ${passed.created_at}, run ${passed.workflow_run?.id}` : `This code (${CODE}) hasn't passed yet: running the full test`)
  }
  if (how !== 'finish') throw new Error('Usage: node scripts/smoke-night.mjs code | start | finish')

  const { jobs } = await api(`/actions/runs/${RUN_ID}/jobs?per_page=100`)
  const bad = notPassed(jobs)
  const body = `The full smoke test didn't pass on \`develop\` at ${SHA}.\n\n- Run: ${RUN_URL}\n- Didn't pass: ${bad.join(', ') || 'the run ended before its checks did'}\n\nIt runs again each night until this code or newer code passes. A group that failed for a known unsteady reason: **Re-run failed jobs** on the run (#1134, D423).`
  // One issue while it stays red: the next nights say so there
  const open = (await api('/issues?state=open&labels=bug&per_page=100')).find(i => i.title === TITLE && !i.pull_request)
  const to = open
    ? await api(`/issues/${open.number}/comments`, { method: 'POST', body: JSON.stringify({ body }) })
    : await api('/issues', { method: 'POST', body: JSON.stringify({ title: TITLE, body, labels: ['bug', 'area:platform'] }) })
  console.log(`${open ? 'Added to' : 'Opened'} ${to.html_url}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2])
