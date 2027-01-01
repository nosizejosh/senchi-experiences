import { and, eq, ne, or } from 'drizzle-orm'
import { z } from 'zod'
import { interestSignup, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { interestConsentSentence, OFFERS_CONSENT, PRIVACY_VERSION } from '../../../shared/utils/wording'
import { privacyVersionNow } from '../../../../booking/server/utils/privacyVersionNow'
import { consentTime } from '../../utils/consentTime'
import { checkConsentToken } from '../../utils/consentToken'

/**
 * POST /api/interest — public (#26, D2). A guest asks to hear when a theme
 * opens (interest-list themes, and every theme until booking opens).
 * Needs a WhatsApp number or an email and the ticked consent box; offers are
 * a separate, unticked choice (PRD). Contact details are never logged or
 * echoed back, and a repeat sign-up looks the same as a new one.
 * The sentence ticked is stored with the privacy notice's version (#439,
 * D133): worked out here as the page works it out, and checked against the
 * words the page sent, so what is kept is what was shown. Words changed in
 * System → Themes since the page opened are still kept, as shown, when the
 * page's signature proves this site showed them in the last 14 days: a
 * sign-up kept on the phone with no signal is not lost (#493, D174).
 */
const body = z.object({
  theme: z.string().regex(/^[a-z0-9-]{2,60}$/),
  name: z.string().trim().max(80).optional().default(''),
  phone: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().toLowerCase().max(254).optional().default(''),
  consent: z.literal(true),
  offers: z.boolean().optional().default(false),
  /** The consent sentence the page showed (#439); a page from before #439 sends none */
  wording: z.string().max(500).optional(),
  /** The page's signature over `wording` (#493, D174) */
  wordingToken: z.string().max(100).optional(),
  /** When the guest ticked the box, from their phone: a sign-up kept offline arrives later (D150) */
  agreedAt: z.string().datetime().optional(),
  /** Honeypot: people never fill it in */
  website: z.string().max(0).optional().default('')
})

export default defineEventHandler(async (event) => {
  if (!allowRequest(`interest:${clientIp(event)}`, 5, 10 * 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many sign-ups from here. Please try again in a few minutes.' })
  }

  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Please give a WhatsApp number or email and tick the box to agree.' })
  }
  const input = parsed.data
  const phone = normalisePhone(input.phone)
  const email = input.email && isEmail(input.email) ? input.email : null
  if (input.phone && !phone) throw createError({ statusCode: 400, statusMessage: 'That WhatsApp number does not look right.' })
  if (input.email && !email) throw createError({ statusCode: 400, statusMessage: 'That email address does not look right.' })
  if (!phone && !email) throw createError({ statusCode: 400, statusMessage: 'Please give a WhatsApp number or an email.' })

  const db = getAdminDB()
  const [t] = await db.select({ id: theme.id, name: theme.name, status: theme.status, content: theme.content }).from(theme)
    .where(and(eq(theme.slug, input.theme), ne(theme.status, 'hidden'))).limit(1)
  if (!t) {
    refusedLater(input.agreedAt, 404, input.theme)
    throw createError({ statusCode: 404, statusMessage: 'Theme not found' })
  }
  let sentence = interestConsentSentence(t)
  // The privacy version the page was built with, when its signature proves it; else today's (D133, D174)
  const signed = input.wording !== undefined ? checkConsentToken(input.theme, input.wording, input.wordingToken) : null
  const version = signed ?? await privacyVersionNow()
  if (input.wording !== undefined && input.wording.trim() !== sentence.trim()) {
    // Words the site showed before they were changed: kept as shown (#493, D174)
    if (!signed) {
      refusedLater(input.agreedAt, 409, input.theme)
      throw createError({ statusCode: 409, statusMessage: 'The words on this page changed since you opened it. Reload the page and tick the box again.' })
    }
    sentence = input.wording.trim()
  }

  // Whose sign-up this is (#1347): the number's own; else one by this email that has no number, or, when they give none, any by it.
  // Another number's stays as it is, though both gave one email: a yes or a no is only ever its own number's
  const rows = await db.select({ id: interestSignup.id, phone: interestSignup.phone, consentOffers: interestSignup.consentOffers }).from(interestSignup)
    .where(and(eq(interestSignup.themeId, t.id), or(phone ? eq(interestSignup.phone, phone) : undefined, email ? eq(interestSignup.email, email) : undefined)))
  const existing = phone ? rows.find(r => r.phone === phone) ?? rows.find(r => !r.phone) : rows.find(r => !r.phone) ?? rows[0]
  // Ticked with an email alone, it isn't a yes from the number kept beside it
  const offers = input.offers && (phone || !existing?.phone ? true : existing.consentOffers)

  // What they agreed to and when (D133, D150, D174). An older version's offers
  // sentence isn't in this release: the version names it
  const agreed = {
    consentAt: consentTime(input.agreedAt),
    receivedAt: new Date(),
    consentOffers: offers,
    consentWording: offers && version.startsWith(PRIVACY_VERSION) ? `${sentence}\n${OFFERS_CONSENT}` : sentence,
    consentVersion: version
  }
  // Signing up again is a fresh agreement (#433, D134): its time and words replace the old, so its months start again
  if (existing && !input.website) {
    await db.update(interestSignup).set({ ...agreed, ...(phone ? { phone } : {}) }).where(eq(interestSignup.id, existing.id))
  }
  if (!existing && !input.website) {
    await db.insert(interestSignup).values({
      themeId: t.id,
      name: input.name || null,
      phone,
      email,
      ...agreed,
      source: 'theme-page'
    })
  }
  return { ok: true }
})

/**
 * A sign-up the phone kept (agreed more than 5 minutes ago) that we refuse is
 * lost for good: the phone drops it on any answer (D150). Say so in the log,
 * with the occasion and the answer only, never who (#493, D174).
 */
function refusedLater(agreedAt: string | undefined, status: number, theme: string) {
  const t = agreedAt ? Date.parse(agreedAt) : Number.NaN
  if (Number.isFinite(t) && t < Date.now() - 5 * 60_000) console.warn(`[interest] a sign-up kept on a phone was refused: ${status} ${theme}`)
}
