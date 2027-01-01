import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Who may read the atlas (#1109, D455). Its contacts, rates and test notes
 * have no way out but the back office: no other server file names its table,
 * and each of its routes asks for a sys-admin before anything else. The guide
 * for guests (#1128, D515) gets `guideEntries()`, which has none of them to give.
 */
const root = join(__dirname, '../../..')
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'server', 'layers', 'app'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /\.(ts|vue)$/.test(f))
const text = (f: string) => readFileSync(join(root, f), 'utf8')
const MAY_READ: Record<string, string> = {
  'server/database/schema/atlas.ts': 'the tables',
  'layers/field/server/utils/atlas.ts': 'the one place that reads them, for the routes below and the scouts\' own prospects',
  'server/database/schema/tips.ts': 'which entry a tip became (#1110, D507): the link, no column of its own',
  'server/database/schema/guide.ts': 'which entry a page on the guide is about (#1128): the link, no column of its own',
  'layers/rules/server/utils/correctiveActionSources.ts': 'the day and the verdict of a test in person, which opens a corrective action (#1126, D478): never a contact, a rate or a note'
}

describe('the atlas is private', () => {
  it('no other file reads its tables', () => {
    // An event's subject type is a word, not the table
    const readers = files.filter(f => /\batlasEntry\b|\batlas_entry\b/.test(text(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replaceAll('type: \'atlas_entry\'', '')))
    expect(readers.sort()).toEqual(Object.keys(MAY_READ).sort())
  })
  it('what reads them is used by nobody but its routes, the scouts\' own files, the checks of their packs (#1106: the kinds, and the product one became), a scout\'s pay (#1107: which prospects are one business), the control room\'s lists (#1246: names and stages), spotters\' tips (#1110: the entry a tip becomes, and whether it is sold), a desk\'s token (#1092, D498: names, kinds, areas and stages, and a new one only heard of), the guide (#1128: guideEntries() and guideGivesAway(), below) and the back office\'s types', () => {
    const THERE = join(root, 'layers/field/server/utils/atlas')
    const users = files.filter(f => [...text(f).matchAll(/from '(\.[^']*)'/g)].some(m => join(root, dirname(f), m[1]!) === THERE))
      .filter(f => !f.startsWith('layers/field/server/api/admin/atlas/') && !f.startsWith('layers/field/app/pages/admin/'))
    expect(users.filter(f => f !== 'layers/rules/server/measures/work.ts').sort(), 'the measure (#1087) may too').toEqual([
      'layers/field/server/api/scout/[slug]/home.get.ts',
      'layers/field/server/utils/atlasDiscovery.ts',
      'layers/field/server/utils/guide.ts',
      'layers/field/server/utils/prospects.ts',
      'layers/field/server/utils/scoutOffice.ts',
      'layers/field/server/utils/scoutPay.ts',
      'layers/field/server/utils/tipInbound.ts',
      'layers/field/server/utils/tipPayouts.ts',
      'layers/field/server/utils/tipRewards.ts',
      'layers/field/server/utils/tips.ts',
      'layers/field/server/utils/verify.ts',
      'layers/ops/server/ops/leave.ts',
      'layers/ops/server/ops/reads.ts',
      'layers/rules/server/utils/controlRoomBehind.ts',
    ])
  })
  it('the guide is given no contact, rate, pin, name, note or way there (#1128, D515)', () => {
    const uses = [...text('layers/field/server/utils/guide.ts').matchAll(/import (?:type )?\{([^}]*)\} from '\.\/atlas'/g)].map(m => m[1]!.trim())
    expect(uses).toEqual(['guideEntries, guideGivesAway, type GuideAreaFacts'])
    const t = text('layers/field/server/utils/atlas.ts')
    const gives = t.slice(t.indexOf('export async function guideEntries'), t.indexOf('/** What words for guests give away'))
    // The pin is read to find the town, and never given
    expect(gives.replace('f.pin && townNear(f.pin, TOWNS)', '')).not.toMatch(/\b(?:pin|contact\w*|rates?|meeting\w*|accessNote|sourceNote|triedNote|consentWho|notSold|f\.name|about)\b/)
    // Words that give a name or a number away are told apart without saying which
    expect(t).toMatch(/export async function guideGivesAway\(id: string, text: string\): Promise<boolean>/)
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

describe('R23 is measured by the atlas (#1087, #1109)', () => {
  // The measures' files come with #1087. Whichever of the two is merged second gives the placeholder there this one line
  const work = 'layers/rules/server/measures/work.ts'
  it.runIf(existsSync(join(root, work)))('atlas_coverage is atlasMeasure(), not the placeholder', () => {
    expect(text(work)).toMatch(/function atlasCoverage\([^)]*\)[^{]*\{\s*return await atlasMeasure\(\)\s*\}/)
  })
  it('atlasMeasure() is there for it', () => expect(text('layers/field/server/utils/atlas.ts')).toContain('export async function atlasMeasure()'))
})
