import { describe, expect, it } from 'vitest'
import { checkProof } from '../../../scripts/pr-guard.mjs'
import { clashes, plainEnv, testLines, withLines } from '../../../scripts/ready.mjs'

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

  it('shows the guard the description with its own result lines in it, as it will be once pasted', () => {
    const body = ['## Proof', '', '- Commands run, with their result lines:', '- Red first: no new check', '- Screenshots: no UI change', '- Test plan on the production build: none'].join('\r\n')
    const proof = (b: string) => checkProof({ body: b, files: ['scripts/a.mjs'], draft: false })
    expect(proof(body)).not.toEqual([])
    expect(proof(withLines(body, ['  - `npm run test:run`: Tests 3207 passed (3207)']))).toEqual([])
  })
})
