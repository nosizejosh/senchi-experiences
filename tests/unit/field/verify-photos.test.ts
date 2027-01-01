/** Which of a pack's photos may go on its draft product, and what each choice needs (#1266, D490) */
import { describe, expect, it } from 'vitest'
import { photoChoiceProblem, photosOffered } from '../../../layers/field/shared/utils/verifyPhotos'
import type { FieldPhotoView } from '../../../layers/field/shared/utils/packs'
import { VERIFY_RULES } from '../../../layers/field/shared/utils/verifyRules'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'

const PHOTOS: FieldPhotoView[] = [{ id: 'a', kind: 'photo', takenBy: null }, { id: 'b', kind: 'photo', takenBy: 'Kofi' }, { id: 'c', kind: 'licence', takenBy: null }, { id: 'd', kind: 'insurance', takenBy: null }]
const no = (rights: Parameters<typeof photosOffered>[1]) => photosOffered(PHOTOS, rights).map(p => [p.id, !!p.no])

describe('which may be used', () => {
  it('papers never; the scout\'s own, and somebody else\'s once the atlas has their yes', () => {
    expect(no('not_asked')).toEqual([['a', false], ['b', true]])
    // "We took them" isn't a yes from whoever the scout named
    expect(no('ours')).toEqual([['a', false], ['b', true]])
    expect(no('allowed')).toEqual([['a', false], ['b', false]])
    expect(no('refused')).toEqual([['a', true], ['b', true]])
  })
  it('says who to ask', () => { expect(photosOffered(PHOTOS, 'not_asked')[1]!.no).toBe('Kofi took it. Get their yes, and put it in the atlas under Photos we have.') })
})

describe('a choice', () => {
  const offers = photosOffered([...PHOTOS, { id: 'e', kind: 'photo', takenBy: null }], 'not_asked')
  const one = { id: 'a', alt: 'A canoe on the bank' }
  it.each([
    ['one with its words', [one], 6, null],
    ['one of somebody\'s who wasn\'t asked', [{ id: 'b', alt: 'A canoe' }], 6, /Kofi took it/],
    ['a paper', [{ id: 'c', alt: 'A licence' }], 6, /isn't in the pack any more/],
    ['no words', [{ id: 'a', alt: '  ' }], 6, /Say what each photo shows/],
    ['words too long', [{ id: 'a', alt: 'x'.repeat(201) }], 6, /Say what each photo shows/],
    ['the same twice', [one, one], 6, /there twice/],
    ['more than the setting', [one, { id: 'e', alt: 'A tree' }], 1, /Choose one photo/]
  ])('%s', (_, chosen, most, says) => {
    const said = photoChoiceProblem(chosen, offers, most)
    if (says) expect(said).toMatch(says)
    else expect(said).toBeNull()
  })
})

describe('the settings', () => {
  it('photos and corrective actions start off, and no more than a product holds', () => {
    expect(VERIFY_RULES.defaults).toMatchObject({ photos: 'off', failedOpens: 'off', mostPhotos: 6 })
    expect(checkRules(VERIFY_RULES, { ...VERIFY_RULES.defaults, mostPhotos: 7 })).toHaveProperty('error')
  })
})
