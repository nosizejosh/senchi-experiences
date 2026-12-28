/**
 * Photos scouts take of a business and its papers (#1103, D444). Technical
 * limits, not business rules (docs/code/55 section 4): what is sent is never
 * kept. Pure, shared by the phone and the server.
 */
/** The phone makes them this size first, so one goes on a weak signal; the server never keeps one larger. Large enough for a listing (1,600 across) and to read a licence by */
export const FIELD_PHOTO_EDGE = 2048
export const FIELD_PHOTO_MAX_BYTES = 10 * 1024 * 1024
export const FIELD_PHOTO_WORDS = {
  none: 'Choose one photo',
  size: 'That photo is over 10 MB. Take it again.',
  type: 'That isn\'t a photo I can read. Take it again.',
  broken: 'That photo didn\'t open. Take it again.'
} as const

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** Where the copy is in the private store; null for anything that isn't three ids */
export const fieldPhotoKey = (orgId: string, prospectId: string, photoId: string) =>
  [orgId, prospectId, photoId].every(x => ID.test(x)) ? `org/${orgId}/scout/${prospectId}/${photoId}.webp` : null
