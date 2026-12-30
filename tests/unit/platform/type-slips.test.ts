import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CEILING, shipped, slips, unread } from '../../../scripts/type-slips.mjs'

describe('type errors that mean the code can\'t work (#771, #772)', () => {
  it('finds a name that doesn\'t exist, a sum on a true/false and a wrong argument count', () => {
    const out = [
      'layers/booking/server/utils/settleCharge.ts(256,122): error TS2304: Cannot find name \'p\'.',
      'layers/x/server/a.ts(1,2): error TS2362: The left-hand side of an arithmetic operation must be of type \'any\', \'number\', \'bigint\' or an enum type.',
      'layers/x/app/B.vue(3,4): error TS2554: Expected 3 arguments, but got 2.'
    ].join('\r\n')
    expect(slips(out).map(e => `${e.file}:${e.line} ${e.code}`)).toEqual(['layers/booking/server/utils/settleCharge.ts:256 TS2304', 'layers/x/server/a.ts:1 TS2362', 'layers/x/app/B.vue:3 TS2554'])
  })

  it('leaves out the long-standing noise, tests, and what is known', () => {
    expect(slips([
      'layers/x/server/a.ts(1,2): error TS2532: Object is possibly \'undefined\'.',
      'tests/unit/a.test.ts(1,2): error TS2554: Expected 1 arguments, but got 0.',
      'server/utils/drivers.ts(122,16): error TS2304: Cannot find name \'hubKV\'.',
      '  Type \'x\' is not assignable to type \'y\'.'
    ].join('\n'))).toEqual([])
  })

  it('finds a table column that isn\'t there, and leaves other missing properties to the ceiling (#1052)', () => {
    const col = 'layers/activity/server/utils/activityWords.ts(40,30): error TS2339: Property \'name\' does not exist on type \'PgTableWithColumns<{ name: "partner_listing"; schema: undefined; columns: { id: PgColumn<{ …\'.'
    expect(slips(`${col}\nlayers/x/app/a.vue(1,2): error TS2339: Property 'x' does not exist on type 'never'.`).map(e => e.file)).toEqual(['layers/activity/server/utils/activityWords.ts'])
  })

  it('names a layer the type check would never read (#1052)', () => {
    const tsconfig = '{"include":["../layers/booking/**/*","../layers/around/app/**/*"],"paths":{"#layers/files":["../layers/files"]}}'
    expect(unread(['booking', 'around', 'files', 'activity', 'book'], tsconfig)).toEqual(['activity', 'book'])
    expect(readFileSync('scripts/type-slips.mjs', 'utf8')).toMatch(/npx\('nuxt', 'prepare'\)/)
  })

  it('a known file with another slip still fails', () => {
    expect(slips('server/utils/drivers.ts(1,1): error TS2304: Cannot find name \'q\'.')).toHaveLength(1)
  })

  it('counts every type error in the code that ships against the ceiling (#985)', () => {
    const out = [
      'layers/x/app/pages/a.vue(1,2): error TS2345: Argument of type \'string\' is not assignable to parameter of type \'Toast\'.',
      'layers\\x\\server\\a.ts(1,2): error TS2532: Object is possibly \'undefined\'.',
      'server/utils/drivers.ts(122,16): error TS2304: Cannot find name \'hubKV\'.',
      'tests/unit/a.test.ts(1,2): error TS2554: Expected 1 arguments, but got 0.',
      '../elsewhere/b.ts(1,2): error TS2339: Property \'a\' does not exist.',
      '  Type \'x\' is not assignable to type \'y\'.'
    ].join('\n')
    expect(shipped(out).map(e => e.file)).toEqual(['layers/x/app/pages/a.vue', 'layers/x/server/a.ts', 'server/utils/drivers.ts'])
    expect(Number.isInteger(CEILING) && CEILING > 0).toBe(true)
  })

  it('runs the vue-tsc the lockfile holds, never a release nobody has looked at (#910)', () => {
    const { devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
    expect(devDependencies['vue-tsc'], 'vue-tsc in devDependencies, at one version').toMatch(/^\d+\.\d+\.\d+$/)
    expect(readFileSync('scripts/type-slips.mjs', 'utf8'), 'npx must not fetch it').toContain("'--no-install', 'vue-tsc'")
  })
})
