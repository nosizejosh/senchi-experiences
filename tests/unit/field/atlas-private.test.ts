import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Who may read the atlas (#1109, D455). Its contacts, rates and test notes
 * have no way out but the back office: no other server file names its table,
 * and each of its routes asks for a sys-admin before anything else. The guide
 * for guests (#1128) adds its own file here, with what it may give.
 */
const root = join(__dirname, '../../..')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'server', 'layers', 'app'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /\.(ts|vue)$/.test(f))
const text = (f: string) => readFileSync(join(root, f), 'utf8')
const MAY_READ: Record<string, string> = {
  'server/database/schema/atlas.ts': 'the tables',
  'layers/field/server/utils/atlas.ts': 'the one place that reads them, for the routes below and the scouts\' own prospects'
}

describe('the atlas is private', () => {
  it('no other file reads its tables', () => {
    // An event's subject type is a word, not the table
    const readers = files.filter(f => /\batlasEntry\b|\batlas_entry\b/.test(text(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replaceAll('type: \'atlas_entry\'', '')))
    expect(readers.sort()).toEqual(Object.keys(MAY_READ).sort())
  })
  it('what reads them is used by nobody but its routes, the scouts\' own files and the back office\'s types', () => {
    const THERE = join(root, 'layers/field/server/utils/atlas')
    const users = files.filter(f => [...text(f).matchAll(/from '(\.[^']*)'/g)].some(m => join(root, dirname(f), m[1]!) === THERE))
      .filter(f => !f.startsWith('layers/field/server/api/admin/atlas/') && !f.startsWith('layers/field/app/pages/admin/'))
    expect(users.sort()).toEqual(['layers/field/server/api/scout/[slug]/home.get.ts', 'layers/field/server/utils/prospects.ts', 'layers/field/server/utils/scoutOffice.ts'])
  })
  it('every route asks for a sys-admin first', () => {
    const routes = files.filter(f => f.startsWith('layers/field/server/api/admin/atlas/'))
    expect(routes.length).toBe(10)
    for (const f of routes) expect(text(f), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}(?:const me = )?await require(?:SysAdmin|MoneyAdmin)\(event\)\n/)
    expect(text('layers/field/server/api/admin/atlas/export.post.ts')).toContain('await requireMoneyAdmin(event)')
  })
  it('a contact leaves only once the look is written down', () => {
    const t = text('layers/field/server/utils/atlas.ts')
    for (const [fn, action] of [['openContact', 'atlas.contact_opened'], ['atlasExport', 'atlas.exported']]) {
      const body = t.slice(t.indexOf(`export async function ${fn}`)).split('\n}\n')[0]!
      expect(body.indexOf(`if (!await trace({ action: '${action}'`), fn).toBeGreaterThan(0)
      expect(body.lastIndexOf('return'), fn).toBeGreaterThan(body.indexOf(`'${action}'`))
    }
  })
})
