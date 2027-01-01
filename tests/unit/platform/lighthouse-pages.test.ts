import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

/**
 * #1188, D424: the Lighthouse gate runs in two groups, each on its own pages.
 * A page left out of both would pass every pull request unmeasured, and a bar
 * asked in one alone would be no bar (D52), so the two are held to the whole.
 */
const root = join(import.meta.dirname, '../../..')
const extra = '/g/abc /booking/SNCH-1?token=x'
/** The config as Lighthouse reads it, in a process of its own: it reads the environment as it loads */
function config(pages?: string) {
  const env = { PATH: process.env.PATH!, LHCI_EXTRA: extra, ...(pages == null ? {} : { LHCI_PAGES: pages }) }
  return JSON.parse(execFileSync('node', ['-p', 'JSON.stringify(require("./lighthouserc.cjs").ci)'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
}
const urls = (pages?: string): string[] => config(pages).collect.url
const steps = parse(readFileSync(join(root, '.github/workflows/smoke.yml'), 'utf8')).jobs.smoke.steps as { name?: string, if?: string, env?: Record<string, string>, run?: string }[]

describe('the Lighthouse gate in two halves (#1188)', () => {
  it('trips measures the pages it is given and nothing else; public adds the site\'s own', () => {
    expect(urls('trips')).toEqual(extra.split(' ').map(p => `http://localhost:3000${p}`))
    const own = urls('public')
    for (const p of ['/', '/stays', '/plan/lake-day-out', '/saved', '/gift', '/near/accra', '/help', '/lake-day-out', '/stay-at-senchi']) expect(own, p).toContain(`http://localhost:3000${p}`)
    expect(JSON.parse(readFileSync(join(root, 'seeds/themes.json'), 'utf8')).themes.length).toBeLessThan(own.length)
  })
  it('with no half named, every page, as before; a word it doesn\'t know stops it', () => {
    expect(urls().sort()).toEqual(urls('public').sort())
    expect(() => config('trip')).toThrow()
  })
  it('the same three runs and the same bars in both', () => {
    const [a, b] = [config('public'), config('trips')]
    expect(a.assert).toEqual(b.assert)
    expect([a.collect.numberOfRuns, b.collect.numberOfRuns]).toEqual([3, 3])
  })
  it('the smoke test runs both halves, each in its own group and never hidden by another check', () => {
    const gates = steps.filter(s => s.run?.includes('lhci autorun'))
    expect(gates.map(s => [s.if!.match(/matrix\.group == '([^']+)'/)![1], s.env!.LHCI_PAGES])).toEqual([['lighthouse', 'public'], ['lighthouse-trips', 'trips']])
    for (const s of gates) expect(s.if).toContain('!cancelled()')
  })
  it('the experience it picks is an ordinary one, not the treasure walk again', () => {
    const pick = steps.find(s => s.env?.LHCI_PAGES === 'public')!.run!.match(/THING=.*jq -r '([^']+)'/)![1]!
    // The walk is first on sale in a group where no other check ran: it was measured twice and no other experience once
    const onSale = JSON.stringify([{ kind: 'stay_night', slug: 'stay' }, { kind: 'activity', slug: 'walk', trail: true }, { kind: 'activity', slug: 'boat' }])
    expect(execFileSync('jq', ['-r', pick], { input: onSale, encoding: 'utf8' }).trim()).toBe('boat')
  })
  it('every page a check leaves is measured, or the group fails', () => {
    const gate = steps.find(s => s.env?.LHCI_PAGES === 'trips')!.run!
    // Every file some smoke check leaves for the gates: a new one must be read here
    const kept = ['.group-page', '.live-page', '.booking-page', '.memories-page', '.in-stay-page', '.rating-pages', '.hunt-page', '.hunt-ticket-pages', '.around-page', '.organiser-page', '.sign-page']
    const written = new Set(execFileSync('git', ['grep', '-hoE', 'writeFileSync\\(\'\\.[a-z-]+-pages?\'', '--', 'scripts'], { cwd: root, encoding: 'utf8' }).match(/\.[a-z-]+-pages?(?=')/g))
    expect([...written].sort()).toEqual([...kept].sort())
    for (const f of kept) expect(gate, f).toContain(`cat ${f}`)
  })
})
