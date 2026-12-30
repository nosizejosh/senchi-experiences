import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'

/** A file .gitignore names came in with a merge: a check's signed links to its own bookings (#1047) */
it('no file that .gitignore names is in the repository', () => {
  const kept = execFileSync('git', ['ls-files', '--cached', '--ignored', '--exclude-standard'], { cwd: join(__dirname, '../../..'), encoding: 'utf8' }).split('\n').filter(Boolean)
  expect(kept, 'git rm --cached <file>').toEqual([])
})
