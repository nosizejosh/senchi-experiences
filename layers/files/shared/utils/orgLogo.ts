/**
 * An organisation's uploaded logo (#751). Pure, so the pages and the server
 * share it. `organization.logo` holds either a link someone set, or the
 * address of a copy we drew and keep: `/api/org-logo/<org id>/<logo id>`.
 */

export const ORG_LOGO_MAX_BYTES = 1024 * 1024
/** What is kept fits in a square of this many pixels, its shape unchanged */
export const ORG_LOGO_EDGE = 512
export const ORG_LOGO_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp'

export const ORG_LOGO_WORDS = {
  none: 'Choose one picture',
  size: 'That logo is over 1 MB. Choose a smaller one.',
  type: 'Choose a JPG, PNG, GIF or WebP picture',
  broken: 'I couldn\'t read that picture. Try another.',
  often: 'You\'ve changed the logo a few times just now. Wait a minute and try again.',
  applying: 'You can add a logo once 82Brands approves your business.',
  lasting: 'That logo address only works on the device that made it. Choose the file again.',
  uploaded: 'Change an uploaded logo by choosing a new file.'
} as const

const ID = '[A-Za-z0-9_-]{1,64}'
const ADDRESS = new RegExp(`^/api/org-logo/(${ID})/(${ID})$`)

export const orgLogoAddress = (orgId: string, logoId: string) => `/api/org-logo/${orgId}/${logoId}`

/** The stored copy's key for an address of ours; null for anything else */
export function orgLogoKey(logo: string | null | undefined): string | null {
  const m = ADDRESS.exec(logo ?? '')
  return m ? `org-logos/${m[1]}/${m[2]}.webp` : null
}

/** A `blob:` or `data:` address is the browser's own, not somewhere a logo lives */
export const isBrowserOnlyAddress = (logo: string) => /^\s*(blob|data):/i.test(logo)

/** What a settings page shows: an old browser-only address was never a picture anyone else could see */
export const shownLogo = (logo: string | null | undefined) => (logo && !isBrowserOnlyAddress(logo) ? logo : undefined)
