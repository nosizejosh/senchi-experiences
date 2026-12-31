/**
 * Photos a partner uploads for a listing (#744, D324). Technical limits, not
 * business rules (docs/code/55 section 4): what is sent is never kept. Pure,
 * shared by the form and the server.
 */
export const LISTING_PHOTO_MAX_BYTES = 10 * 1024 * 1024
export const LISTING_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'
/** Narrower than this and it is blurred across a phone */
export const LISTING_PHOTO_LEAST_WIDTH = 800
/** Uploads one listing may hold at once, those taken off it since included (the nightly job clears them): room to change your mind */
export const LISTING_UPLOADS_MAX = 24
export const LISTING_PHOTO_WORDS = {
  none: 'Choose one photo',
  size: 'That photo is over 10 MB. Choose a smaller one.',
  type: 'Choose a JPEG, PNG or WebP photo',
  broken: 'I couldn\'t read that photo. Try another.',
  small: `That photo is too small: it needs to be at least ${LISTING_PHOTO_LEAST_WIDTH} pixels wide.`,
  often: 'That\'s a lot of photos at once. Wait a few minutes and try again.',
  many: 'You\'ve added a lot of photos to this one today. Save it, and add more tomorrow.'
} as const
/** The fewest letters that say what a photo shows, as the catalogue asks (cleanPhotos) */
export const PHOTO_ALT_MIN = 3
export const PHOTO_ALT_MAX = 200
