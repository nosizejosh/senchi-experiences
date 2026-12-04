/**
 * Who runs this (#194, a Phase 0 slice of #136): the facts a guest can trust
 * about the partner behind an experience, worked out on the server from the
 * product and the partner's profile. Only what is on file is said; nothing is
 * claimed that the back office hasn't recorded.
 */
import { formatDate } from './intlFormat'
export interface TrustInput {
  /** The day the host tried it in person (a publishing check), YYYY-MM-DD */
  testedOn: string | null
  needsLicence: boolean
  licenceOnFile: boolean
  licenceExpiresOn: string | null
  insuranceExpiresOn: string | null
}

export interface TrustFacts {
  /** Month the host tried it, YYYY-MM */
  triedIn: string | null
  /** valid: on file and not expired; on_file: on file, no expiry recorded; expired; null when no licence is needed or none is on file */
  licence: 'valid' | 'on_file' | 'expired' | null
  licenceUntil: string | null
  insuranceUntil: string | null
}

export function trustFacts(p: TrustInput, today: string): TrustFacts {
  let licence: TrustFacts['licence'] = null
  if (p.needsLicence && p.licenceOnFile) {
    if (!p.licenceExpiresOn) licence = 'on_file'
    else licence = p.licenceExpiresOn >= today ? 'valid' : 'expired'
  }
  return {
    triedIn: p.testedOn ? p.testedOn.slice(0, 7) : null,
    licence,
    licenceUntil: licence === 'valid' ? p.licenceExpiresOn : null,
    insuranceUntil: p.insuranceExpiresOn && p.insuranceExpiresOn >= today ? p.insuranceExpiresOn : null
  }
}

/** "November 2026" from YYYY-MM or YYYY-MM-DD */
export function monthYear(iso: string): string {
  return formatDate(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** What each kind of partner does, in guests' words */
export const PARTNER_TYPE_LABEL: Record<string, string> = { cruise: 'Boat cruises', restaurant: 'Restaurant', resort: 'Resort', lodge: 'Lodge', driver: 'Transport', cook: 'Private cook', other: 'Partner' }
