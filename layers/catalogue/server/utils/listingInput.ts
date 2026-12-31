import type { H3Event } from 'h3'
import { z } from 'zod'
import { plainNameProblem } from '~~/server/utils/plainText'
import { PHOTO_ALT_MAX } from '../../shared/utils/listingPhoto'
import { MAX_PHOTOS } from '../../shared/utils/photos'
import { LISTING_LIMITS as MAX, type ListingDetails } from '../../shared/utils/partnerListing'

const lines = z.array(z.string().trim().min(1).max(MAX.line)).max(MAX.lines)
const body = z.object({
  name: z.string().trim().max(MAX.name),
  description: z.string().trim().max(MAX.description),
  kind: z.enum(['experience', 'meal', 'add_on']),
  priceBasis: z.enum(['per_person', 'group']),
  pricePesewas: z.number().int().min(100).max(100_000_000).nullable(),
  included: lines,
  excluded: lines,
  meetingPoint: z.string().trim().max(MAX.meetingPoint),
  durationMinutes: z.number().int().min(5).max(MAX.minutes).nullable(),
  minGuests: z.number().int().min(1).max(MAX.guests),
  maxGuests: z.number().int().min(1).max(MAX.guests).nullable(),
  noticeHours: z.number().int().min(0).max(MAX.noticeHours),
  outdoors: z.boolean(),
  days: z.array(z.number().int().min(0).max(6)).max(7),
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).max(MAX.times),
  places: z.number().int().min(1).max(MAX.places).nullable(),
  /** Which photos may be here is checked when it is saved (listingPhotos.ts); left out, they stay as they are */
  photos: z.array(z.object({ src: z.string().max(600), alt: z.string().trim().max(PHOTO_ALT_MAX) })).max(MAX_PHOTOS).optional()
})

/** A partner's listing as sent, tidied and bounded, finished or not (#138); 400 in plain words */
export async function readListing(event: H3Event): Promise<ListingDetails> {
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Check the form and try again' })
  // It goes into an email to the host (D291): no links or markup
  const problem = parsed.data.name ? plainNameProblem(parsed.data.name, 'A name', 1, MAX.name) : null
  if (problem) throw createError({ statusCode: 400, statusMessage: problem })
  const d = parsed.data
  return { ...d, days: [...new Set(d.days)].sort(), times: [...new Set(d.times)].sort() }
}

/** The partner's owners and admins write; its members read (#64). A sys-admin who isn't a member never writes as the partner */
export async function requireListingAccess(event: H3Event, opts: { write?: boolean } = {}) {
  const access = await requirePartnerAccess(event)
  if (opts.write && !access.canAnswer) throw createError({ statusCode: 403, statusMessage: 'Only your owners and admins can change this' })
  return access
}
