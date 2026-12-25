import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { docsOnly, others, STATUS, verdict } from '../../../scripts/merge-gate.mjs'

/** The status a merge waits for (#881): one name for every check, and never green by accident */
const flow = (f: string) => parse(readFileSync(join(__dirname, '../../../.github/workflows', f), 'utf8'))
const run = (name: string, conclusion: string | null, at = '10:00', status = conclusion ? 'completed' : 'in_progress') => ({ name, conclusion, status, started_at: `2026-12-25T${at}:00Z` })
const green = [run('build-and-test', 'success'), run('docs-guard', 'success'), run('migration-guard', 'success')]
const smoke = { build: 'success', smoke: 'success' }

describe('the merge gate', () => {
  it('passes only when the smoke test, CI and both guards did', () => {
    expect(verdict({ docs: false, smoke, runs: green }).state).toBe('success')
    for (const result of ['failure', 'cancelled', 'skipped']) expect(verdict({ docs: false, smoke: { ...smoke, smoke: result }, runs: green })).toMatchObject({ state: 'failure', why: `Not yet: smoke ${result}` })
    for (const name of others(false)) expect(verdict({ docs: false, smoke, runs: green.map(r => r.name === name ? run(name, 'failure') : r) }).state, name).toBe('failure')
  })
  it('waits for a check that hasn\'t answered, and never passes without one', () => {
    for (const name of others(false)) {
      expect(verdict({ docs: false, smoke, runs: green.filter(r => r.name !== name) }), name).toMatchObject({ state: 'pending', why: `Waiting for ${name}` })
      expect(verdict({ docs: false, smoke, runs: [...green.filter(r => r.name !== name), run(name, null)] }).state, name).toBe('pending')
    }
  })
  it('goes by the newest answer: a replaced or skipped run is none, and a re-run counts', () => {
    expect(verdict({ docs: false, smoke, runs: [...green, run('docs-guard', 'cancelled', '11:00'), run('docs-guard', 'skipped', '12:00')] }).state).toBe('success')
    expect(verdict({ docs: false, smoke, runs: [...green, run('docs-guard', 'failure', '11:00')] }).state).toBe('failure')
    expect(verdict({ docs: false, smoke, runs: [...green, run('docs-guard', 'failure', '09:00')] }).state).toBe('success')
  })
  it('only docs: the guards alone, since CI and the smoke test leave docs out (D68)', () => {
    expect(docsOnly(['docs/a.md', 'docs/x/y.json', 'CLAUDE.md', '.claude/skills/retro/SKILL.md'])).toBe(true)
    expect(docsOnly(['docs/a.md', 'server/a.ts'])).toBe(false)
    expect(docsOnly([])).toBe(false)
    expect(flow('ci.yml').on.pull_request['paths-ignore']).toEqual(['docs/**', '**/*.md'])
    expect(verdict({ docs: true, smoke: { build: 'skipped', smoke: 'skipped' }, runs: green.slice(1) }).state).toBe('success')
    expect(verdict({ docs: true, smoke: {}, runs: [run('docs-guard', 'failure'), run('migration-guard', 'success')] }).state).toBe('failure')
  })
  it('the names it reads are the workflows\' own jobs, and nothing it waits for can be left out of the answer', () => {
    expect(Object.keys(flow('ci.yml').jobs)).toContain('build-and-test')
    expect(Object.keys(flow('docs-guard.yml').jobs)).toContain('docs-guard')
    expect(Object.keys(flow('migration-guard.yml').jobs)).toContain('migration-guard')
    const jobs = flow('smoke.yml').jobs as Record<string, { needs?: string | string[], if?: string }>
    // Every other job of the smoke test is read by the last one, which runs whatever they did
    expect([jobs.verdict!.needs].flat().sort()).toEqual(Object.keys(jobs).filter(j => j !== 'verdict').sort())
    expect(jobs.verdict!.if).toMatch(/^always\(\)/)
    // A path filter on the workflow would leave a docs pull request waiting for ever
    expect(flow('smoke.yml').on.pull_request).not.toHaveProperty('paths-ignore')
    // The release's back-merge says it under the same name
    expect(readFileSync(join(__dirname, '../../../.github/workflows/release.yml'), 'utf8')).toContain(`context="${STATUS}"`)
  })
})
