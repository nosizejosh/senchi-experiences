import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkProof } from '../../../scripts/pr-guard.mjs'
import { behindNewest, clashes, plainEnv, testLines, typeLines, withLines } from '../../../scripts/ready.mjs'

describe('the check before a pull request is marked ready (#964)', () => {
  it('runs the unit tests without the app\'s settings or the smoke test\'s', () => {
    expect(plainEnv({ PATH: '/bin', HOME: '/root', NUXT_DATABASE_URL: 'x', FOUNDER: 'y', CI: 'true' }, ['FOUNDER', 'CI'])).toEqual({ PATH: '/bin', HOME: '/root' })
  })

  it('reads the clashing files off a trial merge', () => {
    expect(clashes('4b825dc642cb6eb9a060e54bf8d69288fbee4904\nscripts/pr-guard.mjs\ndocs/code/35-one-way-doors.md\n')).toEqual(['scripts/pr-guard.mjs', 'docs/code/35-one-way-doors.md'])
    expect(clashes('4b825dc642cb6eb9a060e54bf8d69288fbee4904\n')).toEqual([])
  })

  it('keeps the totals and what failed', () => {
    const out = [
      ' \u001B[31mFAIL\u001B[39m  tests/unit/platform/a.test.ts > names every setting',
      'AssertionError: expected [ \'THEME_PAGE\' ] to deeply equal []',
      '+   "THEME_PAGE",',
      ' \u001B[2m Test Files \u001B[22m 1 failed | 226 passed (227)',
      '      Tests  1 failed | 3209 passed (3210)'
    ].join('\n')
    expect(testLines(out).totals).toEqual(['Test Files 1 failed | 226 passed (227)', 'Tests 1 failed | 3209 passed (3210)'])
    expect(testLines(out).failed.join('\n')).toContain('THEME_PAGE')
  })

  it('keeps the count of type errors, and names the ones in the files this branch changed (#1179)', () => {
    const over = [
      '     app/pages/index.vue:159 TS2322 Type \'string\' is not assignable to type \'number\'.',
      '     layers/rules/server/utils/rulebook.ts:10 TS2724 \'"../conciergeService"\' has no exported member named \'getConciergeSettings\'.',
      'FAIL 291 type errors, over the ceiling of 290: look above for the files you changed'
    ].join('\n')
    expect(typeLines(over, ['layers/rules/server/utils/rulebook.ts', 'docs/README.md'])).toEqual({ total: '291 type errors, over the ceiling of 290', errors: ['layers/rules/server/utils/rulebook.ts:10 TS2724 \'"../conciergeService"\' has no exported member named \'getConciergeSettings\'.'] })
    // A merge can break a file this branch never touched: then all of them are listed
    expect(typeLines(over, ['docs/README.md']).errors).toHaveLength(2)
    expect(typeLines('FAIL layers/a.ts:3 TS2304 Cannot find name \'p\'.', ['layers/a.ts'])).toEqual({ total: 'names or sums that can\'t work', errors: ['layers/a.ts:3 TS2304 Cannot find name \'p\'.'] })
    expect(typeLines('No names that don\'t exist\n290 type errors, ceiling 290', ['layers/a.ts'])).toEqual({ total: '290 type errors, ceiling 290', errors: [] })
  })

  it('shows the guard the description with its own result lines in it, as it will be once pasted', () => {
    const body = ['## Proof', '', '- Commands run, with their result lines:', '- Red first: no new check', '- Screenshots: no UI change', '- Test plan on the production build: none'].join('\r\n')
    const proof = (b: string) => checkProof({ body: b, files: ['scripts/a.mjs'], draft: false })
    expect(proof(body)).not.toEqual([])
    expect(proof(withLines(body, ['  - `npm run test:run`: Tests 3207 passed (3207)']))).toEqual([])
  })
})

describe('a migration numbered below the base branch\'s newest (#1214, #1133)', () => {
  it('is said, since db:generate takes the highest file for the newest', () => {
    const base = ['supabase/migrations/0145_scouts.sql', 'supabase/migrations/0146_scout_packs.sql', 'supabase/migrations/meta/_journal.json']
    expect(behindNewest(['supabase/migrations/0140_mine.sql'], base)).toMatch(/0140.*below.*0146.*draft/s)
    expect(behindNewest(['supabase/migrations/0147_mine.sql'], base)).toBe('')
    expect(behindNewest([], base)).toBe('')
    expect(readFileSync('scripts/ready.mjs', 'utf8')).toMatch(/behindNewest\(git\(/)
  })
})
