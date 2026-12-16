/**
 * Destroying an organisation file for good (#494, D190): what a destroyed
 * row looks like, and the blocks the one-way door must keep. The database
 * behaviour is proved end to end by scripts/destroy-file-check.mjs in the smoke test.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isDestroyed } from '../../../layers/files/shared/utils/destroyFile'

const root = join(__dirname, '../../..')
const src = (p: string) => readFileSync(join(root, p), 'utf8')

describe('a destroyed file', () => {
  it('is a row with no stored path left', () => {
    expect(isDestroyed({ path: '' })).toBe(true)
    expect(isDestroyed({ path: 'org/abc/licence.pdf' })).toBe(false)
  })
})

describe('what can point at a file', () => {
  // A new column holding a file's id must be taught to fileUses(), or a live document could be destroyed
  it('is every file-id column in the schema, all handled by fileUses()', () => {
    const dir = join(root, 'server/database/schema')
    const found = new Set<string>()
    for (const f of readdirSync(dir).filter(n => n.endsWith('.ts'))) {
      const text = readFileSync(join(dir, f), 'utf8')
      for (const m of text.matchAll(/(\w+):\s*(?:uuid|jsonb)\('[^']*(?:file_id|file_ids)'\)/g)) found.add(m[1]!)
    }
    expect([...found].sort()).toEqual(['agreementFileId', 'fileId', 'insuranceFileId', 'licenceFileId', 'photoFileIds', 'safetyFileIds'])
    const util = src('layers/files/server/utils/destroyFile.ts')
    for (const col of found) expect(util, col).toContain(col)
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
