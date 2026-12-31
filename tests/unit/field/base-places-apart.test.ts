import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { basePlace, baseTown } from '../../../server/database/schema'

/**
 * The starter places are kept apart (#1306, D482): what its licence turns on,
 * and what keeps an unchecked row from being sold, shown to a guest, counted
 * for R23 or used on a trip. A file that needs to read them is added here with
 * why, and with a decision.
 */
const root = join(__dirname, '../../..')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'server', 'layers', 'app'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /\.(ts|vue)$/.test(f))
const code = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
const TABLES = /\b(?:basePlace|baseTown|base_place|base_town)\b/

describe('starter places stay apart', () => {
  it('no other file names the tables', () => {
    const MAY: Record<string, string> = {
      'server/database/schema/basePlaces.ts': 'the tables',
      'layers/field/server/utils/baseRead.ts': 'the one that writes them',
      'layers/field/server/utils/basePlaces.ts': 'the scouts\' list and the office\'s counts',
      'layers/field/server/utils/prospects.ts': 'that the row is there, when a prospect is started from it',
      'layers/field/shared/utils/phoneQueue.ts': 'the id in what the phone sends',
      'layers/field/app/utils/scoutStore.ts': 'the id in what the phone sent, to take it off the kept list',
      'layers/field/app/pages/scout/[slug].vue': 'the id in what the phone sends',
      'layers/field/server/api/scout/[slug]/prospects/index.post.ts': 'the id in what the phone sends'
    }
    expect(files.filter(f => TABLES.test(code(f))).sort()).toEqual(Object.keys(MAY).sort())
  })
  it('one file writes them', () => {
    expect(files.filter(f => /\.(?:insert|update|delete)\((?:basePlace|baseTown|table)\)/.test(code(f)) && TABLES.test(code(f)))).toEqual(['layers/field/server/utils/baseRead.ts'])
  })
  it('a prospect takes nothing from a row but its id', () => {
    const t = code('layers/field/server/utils/prospects.ts')
    // Its pin only to see that the scout is anywhere near it
    expect([...new Set([...t.matchAll(/(?<!\.)\bbasePlace\.(\w+)/g)].map(m => m[1]))]).toEqual(['id', 'lat', 'lng'])
    expect(t).toMatch(/\.values\(\{ id: input\.id, organizationId: me\.orgId, areaId: area\.id, scoutId: me\.userId, \.\.\.f, basePlaceId, foundAt:/)
  })
  it('holds no phone, email or person', () => {
    for (const table of [basePlace, baseTown]) expect(getTableConfig(table).columns.map(c => c.name).filter(c => /phone|email|contact|person|user/.test(c))).toEqual([])
  })
  it('each row keeps its source, its licence and when we read it', () => {
    for (const table of [basePlace, baseTown]) expect(getTableConfig(table).columns.map(c => c.name)).toEqual(expect.arrayContaining(['source', 'licence', 'read_at']))
  })
  it('its routes ask for a sys-admin first, and taking it all out for two-step sign-in', () => {
    const routes = files.filter(f => f.startsWith('layers/field/server/api/admin/base-places/'))
    expect(routes).toHaveLength(3)
    for (const f of routes) expect(readFileSync(join(root, f), 'utf8'), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}(?:const me = )?await require(?:SysAdmin|MoneyAdmin)\(event\)\n/)
    expect(code('layers/field/server/api/admin/base-places/remove.post.ts')).toContain('await requireMoneyAdmin(event)')
  })
})
