/**
 * #439, D133: a guest's agreement is stored with the version of the words
 * they saw. A version stays true only if its words never change under it, so
 * this test fingerprints the words and fails when they change without a new
 * version in layers/themes/shared/utils/wording.ts. A version ends with the
 * first 8 characters of its words' fingerprint, so new words always make a
 * new version: a stored version can never come to mean other words.
 *
 * Changed /terms, /privacy, the words around a tick or a sentence on purpose?
 * Set the version the failure prints (today's date and the new fingerprint).
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AGREE_TERMS, BOOKING_TERMS_VERSION, interestConsentSentence, OFFERS_AT_BOOKING, OFFERS_CONSENT, PRIVACY_VERSION } from '../../../layers/themes/shared/utils/wording'

/** The words a page shows: its template, without tags, attributes or spacing */
function pageWords(file: string): string {
  const src = readFileSync(file, 'utf8')
  const template = src.slice(src.indexOf('<template>') + 10, src.lastIndexOf('</template>'))
  return template.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}
const fingerprint = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16)

const today = () => new Date().toISOString().slice(0, 10)

describe('wording versions (#439, D133)', () => {
  it('the booking terms version names the words of /terms, the tick and the booking page\'s terms box', () => {
    const now = fingerprint(pageWords('app/pages/terms.vue'), AGREE_TERMS, pageWords('layers/booking/app/components/TermsAgree.vue')).slice(0, 8)
    expect(BOOKING_TERMS_VERSION.slice(-8), `The booking terms' words changed: set BOOKING_TERMS_VERSION to 'terms-${today()}-${now}'`).toBe(now)
  })

  it('the privacy version names the words of /privacy, the sign-up form and its sentences', () => {
    const now = fingerprint(pageWords('app/pages/privacy.vue'), OFFERS_CONSENT, OFFERS_AT_BOOKING, interestConsentSentence({ name: 'NAME', status: 'bookable' }), pageWords('layers/themes/app/components/InterestSignup.vue')).slice(0, 8)
    expect(PRIVACY_VERSION.slice(-8), `The privacy notice's words changed: set PRIVACY_VERSION to 'privacy-${today()}-${now}'`).toBe(now)
  })

  it('a version is a kind, the date its words changed and their fingerprint', () => {
    expect(BOOKING_TERMS_VERSION).toMatch(/^terms-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}$/)
    expect(PRIVACY_VERSION).toMatch(/^privacy-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}$/)
  })
})

describe('interestConsentSentence: what the page shows is what is stored (#439)', () => {
  const own = { interest: { consentText: 'Email or WhatsApp me when Honeymoon trips open. I can stop these messages at any time.' } }
  it('uses an interest-list occasion\'s own sentence', () => {
    expect(interestConsentSentence({ name: 'Honeymoon', status: 'interest', content: own })).toBe(own.interest.consentText)
  })
  it('uses the standard sentence for a bookable occasion, or one with no sentence of its own', () => {
    const std = 'Message me on WhatsApp, by text or by email when Lake day-out can be booked. I can stop these messages at any time.'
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
      expect(src, f).not.toContain('occasional offers on WhatsApp')
      expect(src, f).not.toContain('can be booked. I can stop')
    }
  })
})
