/** The occasion page's group line says the host's own group size (#674, D297) */
import { describe, expect, it } from 'vitest'
import { groupWords } from '../../../layers/themes/shared/utils/groupWords'

describe('groupWords', () => {
  const lake = { min: 1, max: 10, aboveMaxBy: 'quote' }
  it.each([
    [lake, 10, '1 to 10 people; more than 10 by quote'],
    [lake, 4, '1 to 10 people; more than 4 by quote'],
    [lake, 16, '1 to 10 people; more than 10 by quote'],
    [{ min: 2, max: 20, aboveMaxBy: 'quote' }, 10, '2 to 20 people; more than 10 by quote'],
    [{ min: 12, max: 40 }, 10, '12 to 40 people; by quote'],
    [{ min: 2, max: 2 }, 10, '2 people'],
    [lake, undefined, '1 to 10 people; more than 10 by quote']
  ])('%o with a host that takes %s', (g, takes, words) => expect(groupWords(g, takes)).toBe(words))
  it('says nothing for an occasion with no size', () => expect(groupWords(null, 10)).toBeNull())
})
