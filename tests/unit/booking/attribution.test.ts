import { describe, expect, it } from 'vitest'
import { cleanAttribution, cleanTag, readAttribution } from '../../../layers/booking/shared/utils/attribution'

describe('where a guest came from (#275, D100)', () => {
  it('reads utm tags from a link', () => {
    expect(readAttribution({ utm_source: 'instagram', utm_medium: 'paid-social', utm_campaign: 'Launch Dec 2026' })).toEqual({ source: 'instagram', medium: 'paid-social', campaign: 'launch-dec-2026' })
  })
  it('reads a shared WhatsApp plan link', () => {
    expect(readAttribution({ utm_source: 'whatsapp', utm_campaign: 'group-plan' })).toEqual({ source: 'whatsapp', medium: null, campaign: 'group-plan' })
  })
  it('reads a partner link as source the partner, medium partner', () => {
    expect(readAttribution({ ref: 'dodi-world' })).toEqual({ source: 'dodi-world', medium: 'partner', campaign: null })
  })
  it('gives nothing for a link without tags, so the phone keeps what it had', () => {
    expect(readAttribution({ theme: 'lake-day-out' })).toBeNull()
  })
  it('takes the first of repeated tags', () => {
    expect(readAttribution({ utm_source: ['facebook', 'x'] })?.source).toBe('facebook')
  })
  it('drops anything personal: an email address or a phone number, even spaced out', () => {
    expect(cleanTag('ama@example.com')).toBeNull()
    expect(cleanTag('024 000 0000')).toBeNull()
    expect(cleanTag('call-+233-24-000-0000')).toBeNull()
    expect(cleanAttribution({ source: 'ama@example.com', campaign: '0240000000' })).toBeNull()
    // However it is written (fresh review of #275)
    for (const phone of ['(024) 000 0000', '024 - 000 - 0000', '+233 (24) 000-0000', '024/000/0000', '024.000.0000']) expect(cleanTag(phone), phone).toBeNull()
  })
  it('keeps dates and short numbers in a campaign', () => {
    expect(cleanTag('launch-2026-12-15')).toBe('launch-2026-12-15')
    expect(cleanTag('GH150 OFF')).toBe('gh150-off')
  })
  it('makes any value a short safe tag', () => {
    expect(cleanTag('  <script>alert(1)</script> ')).toBe('scriptalert1script')
    expect(cleanTag('x'.repeat(80))).toHaveLength(60)
    expect(cleanTag('a'.repeat(121))).toBeNull()
    expect(cleanTag(42)).toBeNull()
    expect(cleanTag('---')).toBeNull()
  })
})
