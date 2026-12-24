/**
 * A company's booking link (#585, D256): `/c/<token>`. The phone keeps the
 * token (localStorage, like a group's) and the planner sends it with every
 * quote and booking; only the server turns it into the company and its prices.
 */

/** A link's token: 32 characters of base64url (24 random bytes) */
export const COMPANY_TOKEN = /^[A-Za-z0-9_-]{32}$/

export const COMPANY_LINK_KEY = 'senchi:company'

export interface KeptCompanyLink { token: string, name: string, expiresOn: string }

/** The link this phone keeps, if it's still within its last day (Ghana is UTC all year) */
export function readCompanyLink(storage: Pick<Storage, 'getItem' | 'removeItem'> | null, today = new Date().toISOString().slice(0, 10)): KeptCompanyLink | null {
  if (!storage) return null
  try {
    const v = JSON.parse(storage.getItem(COMPANY_LINK_KEY) ?? 'null') as KeptCompanyLink | null
    if (!v || !COMPANY_TOKEN.test(v.token ?? '') || typeof v.name !== 'string' || !(v.expiresOn >= today)) {
      if (v) storage.removeItem(COMPANY_LINK_KEY)
      return null
    }
    return v
  }
  catch {
    return null
  }
}

/** The token to send with a quote or booking, or nothing */
export function companyToken(): string | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    return readCompanyLink(window.localStorage)?.token
  }
  catch {
    return undefined
  }
}

/** Said on `window` when the link is forgotten, so whatever shows the company's prices goes back to the usual ones (#641) */
export const COMPANY_LINK_FORGOTTEN = 'company-link-forgotten'

/** Forget the link on this phone (it ended, or the person stopped booking for the company) */
export function forgetCompanyLink() {
  try {
    window.localStorage.removeItem(COMPANY_LINK_KEY)
  }
  catch { /* private mode */ }
  window.dispatchEvent(new Event(COMPANY_LINK_FORGOTTEN))
}
