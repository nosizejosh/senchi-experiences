/**
 * scripts/smoke-step.mjs (#798) runs one named step of the smoke test on this
 * machine. It must run the step meant, with the smoke test's env, or say why
 * not: a wrong step or an empty word would look like a check that passed.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, run with no build
import { checkDatabase, commandOf, exportLines, findStep, groupsIn, pgEnv, smokeSteps } from '../../../scripts/smoke-step.mjs'

interface Step { name: string, groups: string[], env: Record<string, string>, run: string }
const { env, steps } = smokeSteps(readFileSync(join(__dirname, '../../../.github/workflows/smoke.yml'), 'utf8')) as { env: Record<string, string>, steps: Step[] }

describe('one smoke step on this machine (#798)', () => {
  it('has the smoke test\'s env, without the one line that is right only in CI', () => {
    expect(env.NUXT_PAYSTACK_SECRET_KEY).toBe('sk_test_ci_dummy')
    expect(env.NUXT_PUBLIC_BRAND_NAME).toBe('Smoke Days Out')
    expect(env).not.toHaveProperty('FRESH_BUILD_SKIP')
  })

  it('finds a step by some of its name, and asks for more when two have it', () => {
    expect(findStep(steps, 'taxes as settings').run).toContain('scripts/tax-check.mjs')
    expect(findStep(steps, 'Load the catalogue seeds').run).toBe('NODE_ENV=test node scripts/seed-catalogue.mjs')
    expect(() => findStep(steps, 'catalogue seeds')).toThrow(/is in 2 steps/)
    expect(() => findStep(steps, 'no such step')).toThrow(/No smoke step/)
  })

  it('fills in the group, and refuses what only GitHub knows', () => {
    const inStay = findStep(steps, 'In-stay ordering, its money')
    expect(commandOf(inStay)).toContain('[ "company" = company ]')
    expect(commandOf(inStay, 'guest')).toContain('[ "guest" = company ]')
    expect(() => commandOf({ name: 'x', groups: [], env: { T: '${{ github.token }}' }, run: 'echo $T' })).toThrow(/github\.token/)
  })

  it('reads one group, several, or none', () => {
    expect(groupsIn('${{ !cancelled() && matrix.group == \'guest\' }}')).toEqual(['guest'])
    expect(groupsIn('contains(fromJSON(\'["guest", "lighthouse"]\'), matrix.group)')).toEqual(['guest', 'lighthouse'])
    expect(groupsIn(undefined)).toEqual([])
  })

  it('prints the env a shell can source, the brand\'s name with it (#1149)', () => {
    const lines = exportLines(env)
    expect(lines).toContain('export NUXT_PUBLIC_BRAND_NAME=\'Smoke Days Out\'')
    expect(lines.some(l => l.startsWith('export NUXT_DATABASE_URL=') && l.includes('localhost'))).toBe(true)
    expect(lines.some(l => l.includes('FRESH_BUILD_SKIP'))).toBe(false)
    expect(exportLines({ A: 'it\'s' })).toEqual(['export A=\'it\'\\\'\'s\''])
  })

  it('no step names the database, so another one on this machine gets the whole setup (#1278)', () => {
    const named = steps.flatMap(s => `${s.run}\n${Object.values(s.env).join('\n')}`.split('\n').filter(l => /-d senchi\b|:5432\/senchi\b/.test(l)).map(l => `${s.name}: ${l.trim().slice(0, 80)}`))
    expect(named).toEqual([])
  })

  it('points psql where the app is pointed (#1278)', () => {
    expect(pgEnv(env.NUXT_DATABASE_URL)).toEqual({ PGHOST: env.PGHOST, PGPORT: '5432', PGUSER: env.PGUSER, PGPASSWORD: env.PGPASSWORD, PGDATABASE: env.PGDATABASE })
    expect(pgEnv('postgres://u:p%40ss@[::1]:6000/second')).toEqual({ PGHOST: '::1', PGPORT: '6000', PGUSER: 'u', PGPASSWORD: 'p@ss', PGDATABASE: 'second' })
  })

  it('refuses a database that isn\'t on this machine, without printing it', () => {
    expect(() => checkDatabase(env.NUXT_DATABASE_URL)).not.toThrow()
    expect(() => checkDatabase('postgres://u:hunter2@db.example.com:5432/x')).toThrow(/^(?!.*(hunter2|example)).*not a database on this machine/)
    expect(() => checkDatabase(undefined)).toThrow(/not a database/)
  })
})

describe('unit tests don\'t see the smoke test\'s settings (#798)', () => {
  it('NUXT_* and PORT are cleared before every test file', () => {
    expect(Object.keys(process.env).filter(n => n === 'PORT' || n.startsWith('NUXT_'))).toEqual([])
  })
})
