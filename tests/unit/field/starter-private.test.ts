import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** The open data never reaches a guest (#1306, D482): three files may name its table, and one route gives guests ours */
const root = join(__dirname, '../../..')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'server', 'layers', 'app'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /\.(ts|vue)$/.test(f))
const text = (f: string) => readFileSync(join(root, f), 'utf8')
const code = (f: string) => text(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
const naming = (r: RegExp) => files.filter(f => r.test(code(f))).sort()

describe('starter places are for scouts and the office', () => {
  it('three files read or write them', () => {
    expect(naming(/\bstarterPlace\b|\bstarter_place\b/)).toEqual(['layers/field/server/utils/starter.ts', 'layers/field/server/utils/starterImport.ts', 'layers/field/server/utils/starterSettle.ts', 'server/database/schema/starter.ts'])
  })
  it('two files read ours, and one of their functions is for guests', () => {
    expect(naming(/\bourPlace\b/)).toEqual(['layers/field/server/utils/starter.ts', 'layers/field/server/utils/starterImport.ts', 'server/database/schema/starter.ts'])
    expect(naming(/\bprovenPlaces\b/)).toEqual(['layers/field/server/api/places/proven.get.ts', 'layers/field/server/utils/starter.ts'])
    const body = code('layers/field/server/utils/starter.ts').split('export async function provenPlaces')[1]!.split('\n}\n')[0]!
    expect(body).not.toMatch(/starterPlace|scoutId|provedAt|fieldProspect/)
  })
  it('System\'s routes ask for a sys-admin first, with two-step sign-in to bring in, drop and delete; the scouts\' ask for a scout', () => {
    const of = (p: string) => files.filter(f => f.startsWith(`layers/field/server/api/${p}`))
    expect(of('admin/starter/').length).toBe(5)
    for (const f of of('admin/starter/')) expect(text(f), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}(?:const me = )?await require(?:SysAdmin|MoneyAdmin)\(event\)\n/)
    for (const f of ['import', 'drop', 'finish']) expect(text(`layers/field/server/api/admin/starter/${f}.post.ts`)).toContain('await requireMoneyAdmin(event)')
    const scouts = [...of('scout/[slug]/places/'), ...of('scout/[slug]/starter/')]
    expect(scouts.length).toBe(3)
    for (const f of scouts) expect(text(f), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}const \{ user, org \} = await requireScout\(event, '(?:create|update)'\)\n/)
  })
  it('a row is settled only by emptying it', () => {
    expect(code('layers/field/server/utils/starterSettle.ts')).toMatch(/set\(\{ \.\.\.EMPTY, outcome/)
    expect(naming(/update\(starterPlace\)/)).toEqual(['layers/field/server/utils/starterSettle.ts'])
  })
})
