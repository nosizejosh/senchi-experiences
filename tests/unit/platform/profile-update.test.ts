import { describe, expect, it } from 'vitest'
import { checkProfileUpdate } from '../../../server/utils/profileUpdate'

/** What a person may change about themselves through /update-user (#472, D175) */
describe('profile updates (#472, D175)', () => {
  it('refuses a photo, whatever its address', () => {
    expect(() => checkProfileUpdate({ image: 'https://tracker.example/x.png' })).toThrow(/photo/)
    expect(() => checkProfileUpdate({ image: null })).toThrow(/photo/)
  })
  it('takes a name of 2 to 80 characters, trimmed', () => {
    const body: Record<string, unknown> = { name: '  Ama Mensah  ' }
    checkProfileUpdate(body)
    expect(body.name).toBe('Ama Mensah')
    for (const name of ['x', '   ', '', 'a'.repeat(81), 42, null]) expect(() => checkProfileUpdate({ name }), String(name)).toThrow(/2 to 80/)
    expect(() => checkProfileUpdate({ name: 'a'.repeat(80) })).not.toThrow()
  })
  it('leaves other updates alone', () => {
    expect(() => checkProfileUpdate({})).not.toThrow()
    expect(() => checkProfileUpdate(undefined)).not.toThrow()
  })
})
