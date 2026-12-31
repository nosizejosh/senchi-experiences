import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openingMessage } from '../../../layers/messaging/shared/utils/openingMessage'
import { anOccasion, occasionNoun } from '../../../layers/catalogue/shared/utils/midSentence'
import { storefrontKey } from '../../../layers/themes/shared/utils/storefront'
import { OCCASION_ADDRESS, movedOccasion, occasionAt, occasionPath, planPath } from '../../../layers/themes/shared/utils/occasionAddress'

const root = join(__dirname, '../../..')
const ids = (JSON.parse(readFileSync(join(root, 'seeds/themes.json'), 'utf8')) as { themes: Array<{ slug: string, name: string }> }).themes.map(t => t.slug)
const names = Object.fromEntries((JSON.parse(readFileSync(join(root, 'seeds/themes.json'), 'utf8')) as { themes: Array<{ slug: string, name: string }> }).themes.map(t => [t.slug, t.name]))

describe('where an occasion\'s pages are (D356)', () => {
  it('a stay at Senchi is at its new address, and its id is found again from it', () => {
    expect(occasionPath('stay-by-the-volta')).toBe('/stay-at-senchi')
    expect(planPath('stay-by-the-volta')).toBe('/plan/stay-at-senchi')
    expect(occasionAt('stay-at-senchi')).toBe('stay-by-the-volta')
    expect(planPath('lake-day-out')).toBe('/plan/lake-day-out')
    expect(occasionAt('lake-day-out')).toBe('lake-day-out')
  })
  it('the old addresses go on to it, with whatever followed', () => {
    expect(movedOccasion('/stay-by-the-volta')).toBe('/stay-at-senchi')
    expect(movedOccasion('/stay-by-the-volta/?utm_source=whatsapp')).toBe('/stay-at-senchi?utm_source=whatsapp')
    expect(movedOccasion('/plan/stay-by-the-volta?stay=senchi-f2&date=2027-03-05')).toBe('/plan/stay-at-senchi?stay=senchi-f2&date=2027-03-05')
    expect(movedOccasion('/plan/stay-by-the-volta/ideas')).toBe('/plan/stay-at-senchi/ideas')
  })
  it('nothing else moves: the new address, other pages, and what programs ask for by id', () => {
    for (const url of ['/', '/stay-at-senchi', '/lake-day-out', '/plan/lake-day-out', '/stay-by-the-volta/ideas', '/api/themes/stay-by-the-volta', '/api/v1/occasions/stay-by-the-volta', '//evil.example/stay-by-the-volta', '/constructor', '/plan/constructor']) expect(movedOccasion(url), url).toBeNull()
  })
  it('an address is never another occasion\'s id', () => {
    for (const [id, address] of Object.entries(OCCASION_ADDRESS)) {
      expect(ids).toContain(id)
      expect(ids).not.toContain(address)
    }
  })
  it('what reads or sends an address follows it: the host\'s brand, the opening message, the page with no signal', () => {
    expect(storefrontKey('/stay-at-senchi')).toBe('o:stay-by-the-volta')
    const m = openingMessage({ occasion: 'A stay at Senchi', slug: 'stay-by-the-volta', base: 'https://example.com', brand: { name: 'Days Out', short: 'Days', tagline: '' } })
    expect(`${m.sms} ${m.text} ${JSON.stringify(m.template)}`).not.toContain('stay-by-the-volta')
    expect(m.sms).toContain('https://example.com/stay-at-senchi')
    // offline.js can't import: its copy of the list is this one
    const copy = readFileSync(join(root, 'public/offline.js'), 'utf8').match(/var ADDRESS = (\{.*\})/)![1]!
    expect(JSON.parse(copy.replaceAll('\'', '"'))).toEqual(OCCASION_ADDRESS)
    for (const id of Object.keys(OCCASION_ADDRESS)) expect(readFileSync(join(root, 'public/offline.js'), 'utf8')).toContain(`'${id}': '${names[id]}'`)
  })
  it('its name reads right in a sentence', () => {
    expect(`Let's plan your ${occasionNoun('A stay at Senchi')}`).toBe('Let\'s plan your stay at Senchi')
    expect(anOccasion('A stay at Senchi')).toBe('a stay at Senchi')
    expect(anOccasion('Anniversary or birthday')).toBe('an anniversary or birthday')
    expect(occasionNoun('Lake day-out')).toBe('lake day-out')
  })
  it('every link to an occasion or its planner is made by it', () => {
    const files = execSync('git ls-files -- layers app server public', { cwd: root }).toString().split('\n').filter(f => /\.(vue|ts|js)$/.test(f) && !f.includes('occasionAddress'))
    const old = Object.keys(OCCASION_ADDRESS).join('|')
    const raw = new RegExp(`/plan/\\$\\{|["'\`}]/(plan/)?(${old})\\b|[\`}]/\\$\\{(t|a|occasion|trip|theme)(\\.value)?\\.(slug|theme)\\}|["'\`]/(plan/)?["'\`] ?\\+ ?p\\.theme`)
    // A bare `/${slug}` is an occasion's only in these two
    const own = ['layers/themes/app/components/OccasionPostcard.vue', 'layers/themes/app/pages/admin/[tenant_slug]/system/themes/[slug].vue']
    for (const f of own) expect(readFileSync(join(root, f), 'utf8'), f).not.toMatch(/`\/\$\{slug\}/)
    expect(files.filter(f => raw.test(readFileSync(join(root, f), 'utf8')))).toEqual([])
  })
})
