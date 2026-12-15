/**
 * #439, D133: a guest's agreement is stored with the version of the words
 * they saw. A version stays true only if its words never change under it, so
 * this test fingerprints the words and fails when they change without a new
 * version in layers/booking/shared/utils/wording.ts.
 *
 * Changed /terms, /privacy or a sentence on purpose? Give the matching
 * version a new date (or a letter after it for a second change that day),
 * then put the fingerprint the failure prints in FINGERPRINTS below.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AGREE_TERMS, BOOKING_TERMS_VERSION, interestConsentSentence, OFFERS_CONSENT, PRIVACY_VERSION } from '../../../layers/booking/shared/utils/wording'

const FINGERPRINTS: Record<string, string> = {
  'terms-2026-12-15': 'ee728e57111328c5',
  'privacy-2026-12-15': 'c9afbc5147fe13cd'
}

/** The words a page shows: its template, without tags, attributes or spacing */
function pageWords(file: string): string {
  const src = readFileSync(file, 'utf8')
  const template = src.slice(src.indexOf('<template>') + 10, src.lastIndexOf('</template>'))
  return template.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}
const fingerprint = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16)

describe('wording versions (#439, D133)', () => {
  it('the booking terms version covers /terms and the tick\'s sentence', () => {
    const now = fingerprint(pageWords('app/pages/terms.vue'), AGREE_TERMS)
    expect(now, `The booking terms' words changed: give BOOKING_TERMS_VERSION a new date and set its fingerprint to ${now}`).toBe(FINGERPRINTS[BOOKING_TERMS_VERSION])
  })

  it('the privacy version covers /privacy, the offers sentence and the standard consent sentence', () => {
    const now = fingerprint(pageWords('app/pages/privacy.vue'), OFFERS_CONSENT, interestConsentSentence({ name: 'NAME', status: 'bookable' }))
    expect(now, `The privacy notice's words changed: give PRIVACY_VERSION a new date and set its fingerprint to ${now}`).toBe(FINGERPRINTS[PRIVACY_VERSION])
  })

  it('versions are dated and every published one keeps its fingerprint', () => {
    expect(BOOKING_TERMS_VERSION).toMatch(/^terms-\d{4}-\d{2}-\d{2}[a-z]?$/)
    expect(PRIVACY_VERSION).toMatch(/^privacy-\d{4}-\d{2}-\d{2}[a-z]?$/)
    for (const v of Object.values(FINGERPRINTS)) expect(v).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('interestConsentSentence: what the page shows is what is stored (#439)', () => {
  const own = { interest: { consentText: 'Email or WhatsApp me when Honeymoon trips open. I can stop these messages at any time.' } }
  it('uses an interest-list occasion\'s own sentence', () => {
    expect(interestConsentSentence({ name: 'Honeymoon', status: 'interest', content: own })).toBe(own.interest.consentText)
  })
  it('uses the standard sentence for a bookable occasion, or one with no sentence of its own', () => {
    const std = 'Message me on WhatsApp or by email when Lake day-out can be booked. I can stop these messages at any time.'
    expect(interestConsentSentence({ name: 'Lake day-out', status: 'bookable', content: own })).toBe(std)
    expect(interestConsentSentence({ name: 'Lake day-out', status: 'interest', content: {} })).toBe(std)
    expect(interestConsentSentence({ name: 'Lake day-out', status: 'interest', content: { interest: { consentText: '  ' } } })).toBe(std)
  })
})

describe('the sentences are said in one place (#439)', () => {
  it('no guest component types its own terms or offers sentence', () => {
    for (const f of ['layers/booking/app/components/BookSheet.vue', 'layers/booking/app/components/TermsAgree.vue', 'layers/themes/app/components/InterestSignup.vue']) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).not.toContain(`>${AGREE_TERMS}<`)
      expect(src, f).not.toContain('<span>I agree to the booking terms')
      expect(src, f).not.toContain('occasional offers. (Optional)<')
      expect(src, f).not.toContain('can be booked. I can stop')
    }
  })
})
