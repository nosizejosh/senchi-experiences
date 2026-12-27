import { describe, expect, it } from 'vitest'
import { groupShares } from '../../../layers/booking/shared/utils/groupShares'

const bed = (productSlug: string, guests: number | null) => ({ productSlug, priceBasis: 'night', guests })
const stop = (productSlug: string, guests: number | null) => ({ productSlug, priceBasis: 'car', guests })
const of = (lines: Parameters<typeof groupShares>[0], guests: number) => Object.fromEntries(groupShares(lines, guests))

describe('groupShares (#829, D363)', () => {
  it('a stop is for the few its line keeps, or everyone', () => {
    expect(of([stop('car', 2), stop('boat', null)], 8)).toEqual({ car: 2, boat: null })
  })
  it('two flats that take the group between them keep their shares', () => {
    expect(of([bed('big', 8), bed('small', 1), stop('car', 2)], 9)).toEqual({ big: 8, small: 1, car: 2 })
  })
  it('beds staff changed: nobody\'s share is known, and other stops keep theirs', () => {
    expect(of([bed('big', 8), stop('car', 2)], 9)).toEqual({ big: null, car: 2 })
    expect(of([bed('big', 8), bed('small', 1), bed('added', null)], 9)).toEqual({ big: null, small: null, added: null })
  })
  it('one more night at a flat is the same few again, not more of them', () => {
    expect(of([bed('big', 8), bed('small', 1), bed('big', 8), bed('small', 1)], 9)).toEqual({ big: 8, small: 1 })
  })
})
