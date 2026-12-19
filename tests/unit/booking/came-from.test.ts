import { describe, expect, it } from 'vitest'
import { readAttribution } from '../../../layers/booking/shared/utils/attribution'
import { cameFromRef, cameFromTags, nextCameFrom } from '../../../layers/booking/shared/utils/cameFrom'

const day = (d: string) => new Date(`${d}T09:00:00Z`)
const ig = { source: 'instagram', medium: 'social', campaign: 'launch' }

describe('where the guest came from, kept on the phone (#384, D112)', () => {
  it('keeps the first tagged link', () => {
    const first = nextCameFrom(null, ig, day('2026-12-15'))
    expect(first).toEqual({ source: 'instagram', medium: 'social', campaign: 'launch', at: '2026-12-15T09:00:00.000Z' })
    expect(nextCameFrom(first, { source: 'whatsapp', medium: null, campaign: 'group-plan' }, day('2026-12-20'))).toBe(first)
  })
  it('leaves nothing for an untagged visit, and keeps what it has', () => {
    expect(nextCameFrom(null, readAttribution({ date: '2027-01-09' }), day('2026-12-15'))).toBeNull()
    const first = nextCameFrom(null, ig, day('2026-12-15'))
    expect(nextCameFrom(first, null, day('2026-12-16'))).toBe(first)
  })
  it('lets a new link count after 30 days, and drops the old one with none', () => {
    const first = nextCameFrom(null, ig, day('2026-12-01'))
    expect(nextCameFrom(first, { source: 'chatgpt.com', medium: null, campaign: null }, day('2026-12-31'))).toEqual({ source: 'chatgpt.com', medium: null, campaign: null, at: '2026-12-31T09:00:00.000Z' })
    expect(nextCameFrom(first, null, day('2026-12-31'))).toBeNull()
    expect(cameFromTags(first, day('2026-12-30'))).toEqual({ ...ig, days: 29 })
    expect(cameFromTags(first, day('2026-12-31'))).toBeNull()
  })
  it('sends only clean tags and whole days since the click, never the date or anything edited on the phone', () => {
    expect(cameFromTags({ source: 'Ama@Example.com', medium: 'Social', campaign: '0244 123 456', at: '2026-12-15T09:00:00.000Z' }, day('2026-12-16'))).toEqual({ source: null, medium: 'social', campaign: null, days: 1 })
    expect(cameFromTags({ source: 'x', medium: null, campaign: null, at: 'yesterday' } as never, day('2026-12-16'))).toBeNull()
    expect(cameFromTags(null, day('2026-12-16'))).toBeNull()
  })
  it('follows the link window setting (#62, D171): 7 days, or up to 90', () => {
    const first = nextCameFrom(null, ig, day('2026-12-01'))
    expect(cameFromTags(first, day('2026-12-07'), 7)).toEqual({ ...ig, days: 6 })
    expect(cameFromTags(first, day('2026-12-08'), 7)).toBeNull()
    expect(nextCameFrom(first, { source: 'later', medium: null, campaign: null }, day('2026-12-08'), 7)?.source).toBe('later')
    expect(cameFromTags(first, day('2027-02-01'), 90)).toEqual({ ...ig, days: 62 })
  })
  it('names a partner or affiliate link for the price, with its days', () => {
    expect(cameFromRef({ source: 'check-creator', medium: 'partner', campaign: null, days: 3 })).toEqual({ slug: 'check-creator', days: 3 })
    expect(cameFromRef({ source: 'instagram', medium: 'social', campaign: null, days: 3 })).toBeNull()
    expect(cameFromRef(null)).toBeNull()
  })
  it('reads a partner link and the WhatsApp plan link', () => {
    expect(nextCameFrom(null, readAttribution({ ref: 'dodi-world' }), day('2026-12-15'))).toMatchObject({ source: 'dodi-world', medium: 'partner' })
    expect(nextCameFrom(null, readAttribution({ utm_source: 'whatsapp', utm_campaign: 'group-plan' }), day('2026-12-15'))).toMatchObject({ source: 'whatsapp', campaign: 'group-plan' })
  })
})
