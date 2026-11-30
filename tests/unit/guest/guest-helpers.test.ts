/** Guest-site helpers (#26): contact checks and cedi display. */
import { describe, expect, it } from 'vitest'
import { isEmail, normalisePhone } from '../../../layers/themes/shared/utils/contact'
import { bookingModeLabel, formatCedis, priceBasisLabel } from '../../../layers/catalogue/shared/utils/money'

describe('normalisePhone', () => {
  it.each([
    ['024 123 4567', '+233241234567'],
    ['0241234567', '+233241234567'],
    ['+233 24 123 4567', '+233241234567'],
    ['233241234567', '+233241234567'],
    ['(020) 123-4567', '+233201234567'],
    ['+44 7700 900123', '+447700900123']
  ])('%s → %s', (input, out) => expect(normalisePhone(input)).toBe(out))

  it.each(['', '12345', '024123456', '+0 123', 'call me', '+233 24 123 45678'])('refuses %j', input => {
    expect(normalisePhone(input)).toBeNull()
  })
})

describe('isEmail', () => {
  it('accepts ordinary addresses', () => expect(isEmail('ama@example.com.gh')).toBe(true))
  it.each(['', 'ama', 'ama@', '@x.com', 'a b@x.com', 'ama@x'])('refuses %j', v => expect(isEmail(v)).toBe(false))
})

describe('formatCedis', () => {
  it('shows whole cedis without decimals and pesewas with two', () => {
    expect(formatCedis(120000)).toBe('GH₵1,200')
    expect(formatCedis(35050)).toBe('GH₵350.50')
    expect(formatCedis(0)).toBe('GH₵0')
  })
  it('returns null for no price', () => {
    expect(formatCedis(null)).toBeNull()
    expect(formatCedis(undefined)).toBeNull()
  })
  it('labels bases and booking modes', () => {
    expect(priceBasisLabel('per_person')).toBe('a person')
    expect(bookingModeLabel('on_request')).toBe('On request')
    expect(bookingModeLabel(null)).toBe('')
  })
})
