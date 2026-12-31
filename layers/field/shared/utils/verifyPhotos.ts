/**
 * Which of a pack's photos may go on its draft product (#1266, D490). Papers
 * never. Whose photo it is decides the rest: the scout works for us, and
 * anyone else named as having taken one has to have said yes, which the atlas
 * keeps. Pure, shared by the server and the page; unit-tested in
 * tests/unit/field/verify-photos.test.ts.
 */
import { PHOTO_ALT_MAX, PHOTO_ALT_MIN } from '../../../catalogue/shared/utils/listingPhoto'
import type { AtlasPhotoRights } from './atlas'
import type { FieldPhotoView } from './packs'

export interface PhotoChoice { id: string, /** What it shows, in words */ alt: string }
export interface PhotoOffer { id: string, takenBy: string | null, /** Why it can't be used; null when it can */ no: string | null }

export const photosOffered = (photos: FieldPhotoView[], rights: AtlasPhotoRights): PhotoOffer[] =>
  photos.filter(p => p.kind === 'photo').map(({ id, takenBy }) => ({
    id, takenBy,
    no: rights === 'refused'
      ? 'The atlas says we may not use the photos of this place.'
      : takenBy && rights !== 'allowed' ? `${takenBy} took it. Get their yes, and put it in the atlas under Photos we have.` : null
  }))

/** What is wrong with a choice, or null: within the most, each offered and once, each with its words */
export function photoChoiceProblem(chosen: PhotoChoice[], offers: PhotoOffer[], most: number): string | null {
  if (chosen.length > most) return `Choose ${most === 1 ? 'one photo' : `up to ${most} photos`}.`
  if (new Set(chosen.map(c => c.id)).size !== chosen.length) return 'The same photo is there twice.'
  for (const c of chosen) {
    const o = offers.find(x => x.id === c.id)
    if (!o) return 'One of the photos isn\'t in the pack any more. Reload the page.'
    if (o.no) return o.no
    const words = c.alt.trim()
    if (words.length < PHOTO_ALT_MIN || words.length > PHOTO_ALT_MAX) return 'Say what each photo shows, for someone who can\'t see it.'
  }
  return null
}
