/**
 * A person's own profile photo in the back office (#501, D296). Pure, so the
 * page and the server share it. `user.image` holds the photo's address on
 * this site, `/api/people/<user id>/photo/<photo id>`, and nothing else says
 * where the copy is: its key in the private store follows from the two ids.
 */

/** What may be sent: a phone's photo fits; it is never kept at this size */
export const STAFF_PHOTO_MAX_BYTES = 10 * 1024 * 1024
/** What is kept: a square of this many pixels, enough for the largest avatar on a sharp screen */
export const STAFF_PHOTO_EDGE = 256
export const STAFF_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'

export const STAFF_PHOTO_WORDS = {
  none: 'Choose one photo',
  size: 'That photo is over 10 MB. Choose a smaller one.',
  type: 'Choose a JPEG, PNG or WebP photo',
  broken: 'I couldn\'t read that photo. Try another.',
  often: 'You\'ve changed your photo a few times just now. Wait a minute and try again.'
} as const

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const ADDRESS = new RegExp(`^/api/people/(${ID})/photo/(${ID})$`)

export const staffPhotoAddress = (userId: string, photoId: string) => `/api/people/${userId}/photo/${photoId}`

/** The stored copy's key for an address of ours; null for anything else (none, or a Google photo's link) */
export function staffPhotoKey(image: string | null | undefined): string | null {
  const m = ADDRESS.exec(image ?? '')
  return m ? `people/${m[1]}/${m[2]}.webp` : null
}
