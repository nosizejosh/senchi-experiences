import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OCCASION_ADDRESS, movedOccasion, occasionAt, occasionPath, planPath } from '../../../layers/themes/shared/utils/occasionAddress'

const root = join(__dirname, '../../..')
const ids = (JSON.parse(readFileSync(join(root, 'seeds/themes.json'), 'utf8')) as { themes: Array<{ slug: string }> }).themes.map(t => t.slug)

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
    for (const url of ['/', '/stay-at-senchi', '/lake-day-out', '/plan/lake-day-out', '/stay-by-the-volta/ideas', '/api/themes/stay-by-the-volta', '/api/v1/occasions/stay-by-the-volta', '//evil.example/stay-by-the-volta']) expect(movedOccasion(url), url).toBeNull()
  })
  it('an address is never another occasion\'s id', () => {
    for (const [id, address] of Object.entries(OCCASION_ADDRESS)) {
      expect(ids).toContain(id)
      expect(ids).not.toContain(address)
    }
  })
  it('every link to an occasion or its planner is made by it', () => {
    const files = execSync('git ls-files -- layers app server', { cwd: root }).toString().split('\n').filter(f => /\.(vue|ts)$/.test(f) && !f.includes('occasionAddress'))
    const old = Object.keys(OCCASION_ADDRESS).join('|')
    const raw = new RegExp(`/plan/\\$\\{|["'\`}]/(plan/)?(${old})\\b|[\`}]/\\$\\{(t|occasion|trip|theme)(\\.value)?\\.(slug|theme)\\}`)
    expect(files.filter(f => raw.test(readFileSync(join(root, f), 'utf8')))).toEqual([])
  })
})
