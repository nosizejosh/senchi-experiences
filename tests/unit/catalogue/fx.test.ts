import { describe, expect, it } from 'vitest'
import { approxForeign, currencyForLocale, parseErApi } from '../../../layers/catalogue/shared/utils/fx'

const rates = { rates: { GBP: 0.052, USD: 0.066, EUR: 0.061 }, updated: 'Wed, 02 Dec 2026 00:02:31 +0000' }

describe('currencyForLocale (#195)', () => {
  it('picks pounds, dollars or euros by the browser region', () => {
    expect(currencyForLocale('en-GB')).toBe('GBP')
    expect(currencyForLocale('en-US')).toBe('USD')
    expect(currencyForLocale('fr-CA')).toBe('USD')
    expect(currencyForLocale('de-DE')).toBe('EUR')
    expect(currencyForLocale('nl_NL')).toBe('EUR')
  })

  it('shows nothing for Ghana, other regions or a bare language', () => {
    expect(currencyForLocale('en-GH')).toBeNull()
    expect(currencyForLocale('en-NG')).toBeNull()
    expect(currencyForLocale('en')).toBeNull()
    expect(currencyForLocale('')).toBeNull()
    expect(currencyForLocale(undefined)).toBeNull()
  })
})

describe('approxForeign', () => {
  it('rounds so it never looks exact', () => {
    expect(approxForeign(35200, 'GBP', rates)).toBe('about £18') // GH₵352 × 0.052 = 18.30
    expect(approxForeign(70400, 'USD', rates)).toBe('about $46') // 46.46
    expect(approxForeign(1500000, 'GBP', rates)).toBe('about £780') // 780
    expect(approxForeign(2500000, 'EUR', rates)).toBe('about €1,530') // 1525 → nearest 10
    expect(approxForeign(1000, 'GBP', rates)).toBe('about £1')
  })

  it('gives nothing without an amount, a currency or a rate', () => {
    expect(approxForeign(null, 'GBP', rates)).toBeNull()
    expect(approxForeign(0, 'GBP', rates)).toBeNull()
    expect(approxForeign(35200, null, rates)).toBeNull()
    expect(approxForeign(35200, 'GBP', null)).toBeNull()
    expect(approxForeign(35200, 'GBP', { rates: {}, updated: null })).toBeNull()
  })
})

describe('parseErApi', () => {
  it('keeps pounds, dollars and euros from a GHS reply', () => {
    expect(parseErApi({ result: 'success', base_code: 'GHS', time_last_update_utc: 'x', rates: { GHS: 1, GBP: 0.052, USD: 0.066, EUR: 0.061, NGN: 100 } }))
      .toEqual({ rates: { GBP: 0.052, USD: 0.066, EUR: 0.061 }, updated: 'x' })
  })

  it('refuses errors, another base and bad numbers', () => {
    expect(parseErApi({ result: 'error' })).toBeNull()
    expect(parseErApi({ result: 'success', base_code: 'USD', rates: { GBP: 0.8 } })).toBeNull()
    expect(parseErApi({ result: 'success', base_code: 'GHS', rates: { GBP: 'x', USD: -1 } })).toBeNull()
    expect(parseErApi(null)).toBeNull()
  })
})
