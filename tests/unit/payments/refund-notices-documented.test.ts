import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The checks' stand-in Paystack sends what Paystack's docs show, not what we
 * imagine (#777): a refund notice goes through `refundNotice()`. The lost
 * refund check also sends a few by hand: with an id, a repeat, one with nothing.
 */
const BY_HAND = ['refund-lost-check.mjs']
const byHand = (text: string) => /\bnotify\([^)]*['"`]refund\./.test(text)

describe('refund notices in the checks (#777)', () => {
  const dir = join(__dirname, '../../../scripts')
  const scripts = readdirSync(dir).filter(f => f.endsWith('.mjs')).map(f => ({ f, text: readFileSync(join(dir, f), 'utf8') }))

  it('are sent by refundNotice(), in the documented shape', () => {
    expect(scripts.filter(s => byHand(s.text)).map(s => s.f)).toEqual(BY_HAND)
    expect(scripts.filter(s => /\brefundNotice\(/.test(s.text)).length).toBeGreaterThan(5)
  })

  it('the scan sees one sent by hand', () => {
    expect(byHand("await notify(H, sk, 'refund.processed', { id: 1 })")).toBe(true)
    expect(byHand("await notify('refund.failed', { id: 1 })")).toBe(true)
    expect(byHand("await refundNotice(H, sk, db, 'refund.processed', {})")).toBe(false)
  })
})
