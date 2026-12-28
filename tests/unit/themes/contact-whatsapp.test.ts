import { describe, expect, it } from 'vitest'
import { whatsappLink } from '../../../layers/themes/shared/utils/contact'

describe('whatsappLink (#189)', () => {
  it('opens a chat with the support number and names the page', () => {
    const href = whatsappLink('233242706972', 'https://example.com/plan/lake-day-out')!
    expect(href.startsWith('https://wa.me/233242706972?text=')).toBe(true)
    expect(decodeURIComponent(href.split('text=')[1]!)).toBe('Hi! I have a question about this page: https://example.com/plan/lake-day-out')
  })

  it('accepts local and plus forms of the number', () => {
    expect(whatsappLink('024 270 6972')).toBe('https://wa.me/233242706972?text=Hi!%20I%20have%20a%20question.')
    expect(whatsappLink('+44 7700 900123')?.startsWith('https://wa.me/447700900123')).toBe(true)
  })

  it('takes a number set in digits alone, which Nuxt hands over as a number (#1176)', () => {
    expect(whatsappLink(233242706972)).toBe('https://wa.me/233242706972?text=Hi!%20I%20have%20a%20question.')
    expect(whatsappLink(12345)).toBeNull()
  })

  it('gives no link without a usable number', () => {
    expect(whatsappLink('')).toBeNull()
    expect(whatsappLink(undefined)).toBeNull()
    expect(whatsappLink('call me')).toBeNull()
  })
})
