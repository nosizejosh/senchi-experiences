/**
 * Destroying an organisation file for good (#494, D190): what a destroyed
 * row looks like, and the blocks the one-way door must keep. The database
 * behaviour is proved end to end by scripts/destroy-file-check.mjs in the smoke test.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isDestroyed, usesText } from '../../../layers/files/shared/utils/destroyFile'

const root = join(__dirname, '../../..')
const src = (p: string) => readFileSync(join(root, p), 'utf8')

describe('a destroyed file', () => {
  it('is a row with no stored path left', () => {
    expect(isDestroyed({ path: '' })).toBe(true)
    expect(isDestroyed({ path: 'org/abc/licence.pdf' })).toBe(false)
  })

  it('says what still points at a file, or nothing', () => {
    expect(usesText([])).toBe('')
    expect(usesText(['a current partner check (Insurance)', 'a signed agreement'])).toBe('Still in use: a current partner check (Insurance); a signed agreement.')
  })
})

describe('the door stays shut', () => {
  const destroy = src('layers/files/server/api/admin/files/destroy.post.ts')
  const util = src('layers/files/server/utils/destroyFile.ts')

  it('needs a sys-admin with two-step sign-in, checked on the server', () => {
    expect(destroy).toMatch(/requireFileAdmin\(event, \{ twoStep: true \}\)/)
    expect(src('layers/files/server/api/admin/files/archived.get.ts')).toMatch(/requireFileAdmin\(event\)/)
  })

  it('refuses a live file, one still in use, and a name that has changed, before deleting anything', () => {
    const at = (s: string) => util.indexOf(s)
    expect(at('Archive the file first')).toBeGreaterThan(-1)
    expect(at('Still in use')).toBeGreaterThan(-1)
    expect(at('not what you were shown')).toBeGreaterThan(-1)
    expect(at('storage.delete(')).toBeGreaterThan(at('Still in use'))
    expect(at('storage.delete(')).toBeGreaterThan(at('not what you were shown'))
    expect(at('storage.delete(')).toBeGreaterThan(at('Archive the file first'))
  })

  it('keeps the file name out of the audit', () => {
    const audit = util.slice(util.indexOf('org_destroy'))
    expect(audit).not.toMatch(/originalName|expectName|\.name\b/)
  })

  it('never opens a destroyed file', () => {
    expect(src('layers/files/server/utils/orgFiles.ts')).toMatch(/row\.path === ''/)
  })
})
