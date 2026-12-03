import { describe, expect, it } from 'vitest'
import { midSentence } from '../../../layers/catalogue/shared/utils/midSentence'

describe('midSentence (#232)', () => {
  it('lowercases an ordinary first word', () => {
    expect(midSentence('Island cruise on the Volta')).toBe('island cruise on the Volta')
    expect(midSentence('Cabin for two')).toBe('cabin for two')
    expect(midSentence('Simple decorated set-up')).toBe('simple decorated set-up')
  })
  it('keeps unit codes and acronyms as they are', () => {
    expect(midSentence('F3, a flat for two')).toBe('F3, a flat for two')
    expect(midSentence('F4, the garden flat')).toBe('F4, the garden flat')
    expect(midSentence('GH day trip')).toBe('GH day trip')
  })
  it('leaves an empty name alone', () => {
    expect(midSentence('')).toBe('')
  })
})
