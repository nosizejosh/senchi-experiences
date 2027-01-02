/**
 * The test stock the checks use doesn't run out (#1014, D543). On staging it
 * ends on the day the seed files give; where the checks run it counts from the
 * day it is seeded. Without that, every check that names a test lodge, pick-up
 * or walk fails from 8 February 2027, and two blocks of the smoke test stop
 * testing anything without a sound.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, run with no build
import { stockEnds, stockOn } from '../../../scripts/lib/test-stock.mjs'

const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')
const { stockUntil, hostUnitsUntil } = JSON.parse(read('seeds/test-stays.json')) as { stockUntil: string, hostUnitsUntil: string }
const on = (date: string, env: Record<string, string> = {}) => ({ now: Date.parse(`${date}T12:00:00Z`), env })
const checks = { NODE_ENV: 'test' }
const lines = (f: string, like: RegExp) => read(f).split('\n').filter(l => like.test(l)).map(l => l.trim().slice(0, 160))
/** Each line of a workflow or a skill that seeds a database */
const seeding = (f: string) => lines(f, /node scripts\/seed-catalogue\.mjs/)

describe('how long the test stock is loaded (#1014, D543)', () => {
  it('where the checks run, 90 days from the day it is seeded, whatever the files say', () => {
    expect(stockEnds(stockUntil, on('2027-02-09', checks))).toBe('2027-05-10')
    for (const date of ['2027-01-01', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-28', '2028-01-01', '2030-06-15'])
      expect([date, stockOn(stockUntil, on(date, checks)), stockOn(hostUnitsUntil, on(date, checks))]).toEqual([date, true, true])
  })
  it('anywhere else, until the day before the file\'s', () => {
    for (const env of [{}, { NODE_ENV: 'production' }, { NODE_ENV: 'development' }] as Record<string, string>[]) {
      expect(stockEnds(stockUntil, on('2027-02-09', env))).toBe(stockUntil)
      expect([stockOn('2027-02-08', on('2027-02-07', env)), stockOn('2027-02-08', on('2027-02-08', env)), stockOn('2027-02-08', on('2027-02-09', env))]).toEqual([true, false, false])
    }
  })
  it('the seed asks nothing else: no date of its own', () => {
    expect(lines('scripts/seed-catalogue.mjs', /toISOString|Date\.now|new Date/)).toEqual([])
  })
  it('every database made for the checks is seeded as one', () => {
    for (const [f, n] of [['.github/workflows/smoke.yml', 3], ['.github/workflows/concierge-model-test.yml', 1], ['.claude/skills/verify/SKILL.md', 1]] as const) {
      expect(seeding(f), f).toHaveLength(n)
      expect(seeding(f).filter(l => !l.includes('NODE_ENV=test node scripts/seed-catalogue.mjs')), f).toEqual([])
    }
  })
  it('staging and production never are', () => {
    expect(seeding('.github/workflows/migrate.yml')).toHaveLength(2)
    expect(lines('.github/workflows/migrate.yml', /NODE_ENV/)).toEqual([])
  })
  it('no check is left out from a date on, which would pass and test nothing', () => {
    expect(lines('.github/workflows/smoke.yml', /stockUntil|hostUnitsUntil/)).toEqual([])
  })
})
