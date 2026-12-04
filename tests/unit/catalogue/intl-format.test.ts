/**
 * formatDate and formatNumber (#243) give exactly what the browser's Intl
 * gives for the options guest pages use, without loading Intl on a phone.
 */
import { describe, expect, it } from 'vitest'
import { formatDate, formatNumber } from '../../../layers/catalogue/shared/utils/intlFormat'
import { formatCedis } from '../../../layers/catalogue/shared/utils/money'

const OPTIONS: Intl.DateTimeFormatOptions[] = [
  { weekday: 'short', day: 'numeric', timeZone: 'UTC' },
  { month: 'short', timeZone: 'UTC' },
  { month: 'long', year: 'numeric', timeZone: 'UTC' },
  { weekday: 'long', timeZone: 'UTC' },
  { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' },
  { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }
]

describe('formatDate', () => {
  it('matches toLocaleDateString(en-GB) every day of a year, for every option set used', () => {
    for (let i = 0; i < 366; i++) {
      const d = new Date(Date.UTC(2027, 0, 1 + i))
      for (const o of OPTIONS) expect(formatDate(d, o), `${d.toISOString()} ${JSON.stringify(o)}`).toBe(d.toLocaleDateString('en-GB', o))
    }
  })
  it('falls back to Intl for anything else', () => {
    const d = new Date(Date.UTC(2027, 2, 6, 14, 5))
    const o: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }
    expect(formatDate(d, o)).toBe(d.toLocaleDateString('en-GB', o))
  })
})

describe('formatNumber and formatCedis', () => {
  it('matches toLocaleString for whole and two-decimal amounts', () => {
    for (const n of [0, 5, 99, 704, 1000, 1408, 12345, 939000, 1234567, 350.5, 0.05, 1999.99, 100000.1]) {
      for (const d of [0, 2]) {
        const o = { minimumFractionDigits: d, maximumFractionDigits: d }
        expect(formatNumber(n, o, 'en-GH')).toBe(n.toLocaleString('en-GH', o))
      }
      if (Number.isInteger(n)) expect(formatNumber(n)).toBe(n.toLocaleString('en-GB'))
    }
  })
  it('formats pesewas as cedis', () => {
    expect(formatCedis(120000)).toBe('GH₵1,200')
    expect(formatCedis(35050)).toBe('GH₵350.50')
    expect(formatCedis(93900)).toBe('GH₵939')
    expect(formatCedis(null)).toBeNull()
  })
})
