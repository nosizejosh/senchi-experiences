/**
 * Telling sys-admins when a bookable theme loses a bundle product (#485,
 * D265), where System → Themes and Catalogue only flag it (D135). Pure and
 * unit-tested (tests/unit/themes/theme-bundle-alerts.test.ts). Each gap (a
 * theme and a product) is told once when it is first found and once more if
 * it is still there some days later (System → Reminders, 3 by default; #660,
 * D271). Theme and product addresses only: no guest, no partner contact.
 */
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'

/** A bookable theme's bundle product that is not on sale (from `bookableThemesMissingProducts()`) */
export interface BundleGap { theme: string, product: string, label: string, reason: string }

/** A gap that has been found and not cleared yet (a `theme_bundle_alert` row) */
export interface OpenGap {
  id: string
  themeSlug: string
  productSlug: string
  label: string
  reason: string
  notifiedAt: Date | null
  /** How the first word went: `email`, or `none` (no address or email set up, so never reminded either) */
  notifiedVia: string | null
  remindedAt: Date | null
}

/** A gap still there this many days after its first email is told once more (System → Reminders) */
const AGAIN_DAYS = REMINDER_RULES.defaults.themeBundleAgainDays

const key = (theme: string, product: string) => `${theme}\u0000${product}`

/** Which gaps are new (to store) and which open rows are closed (the product is back, or the theme no longer bookable) */
export function planGaps(missing: BundleGap[], open: OpenGap[]): { raise: BundleGap[], clear: string[] } {
  const now = new Set(missing.map(g => key(g.theme, g.product)))
  const have = new Set(open.map(o => key(o.themeSlug, o.productSlug)))
  const seen = new Set<string>()
  const raise = missing.filter((g) => {
    const k = key(g.theme, g.product)
    if (have.has(k) || seen.has(k)) return false
    seen.add(k)
    return true
  })
  return { raise, clear: open.filter(o => !now.has(key(o.themeSlug, o.productSlug))).map(o => o.id) }
}

/** What to say this run: the gaps never told, and the ones emailed and still open past the days, never reminded (a gap marked `none` was never emailed, so it gets no reminder) */
export function dueGaps(open: OpenGap[], nowAt: Date, againDays = AGAIN_DAYS): { first: OpenGap[], again: OpenGap[] } {
  const wait = againDays * 86_400_000
  return {
    first: open.filter(o => !o.notifiedAt),
    again: open.filter(o => o.notifiedAt && o.notifiedVia === 'email' && !o.remindedAt && nowAt.getTime() - o.notifiedAt.getTime() >= wait)
  }
}

/** One email for what is new and what is still missing, with a link to System → Themes; occasions by their names where given (`names`, by slug) */
export function bundleAlertMessage(first: OpenGap[], again: OpenGap[], base: string, platformSlug = '82brands', names: Record<string, string> = {}, againDays = AGAIN_DAYS) {
  const n = first.length + again.length
  const name = (g: OpenGap) => names[g.themeSlug] ?? g.themeSlug
  const line = (g: OpenGap) => `- ${name(g)}: ${g.label} (${g.productSlug}), ${g.reason}`
  const link = `${base}/admin/${platformSlug}/system/themes`
  const one = (first[0] ?? again[0])!
  return {
    subject: n === 1
      ? `Senchi: ${name(one)} is bookable but ${one.label} is not on sale`
      : `Senchi: ${n} bundle items of bookable occasions are not on sale`,
    text: [
      ...(first.length ? [`${first.length === 1 ? 'This item' : 'These items'} in a bookable occasion's default bundle ${first.length === 1 ? 'is' : 'are'} not on sale in Catalogue, so guests see ${first.length === 1 ? 'that stop' : 'those stops'} without a price:`, ...first.map(line), ''] : []),
      ...(again.length ? [`Still not on sale ${againDays === 1 ? '1 day' : `${againDays} days`} after the last email (this is the only reminder):`, ...again.map(line), ''] : []),
      `System → Themes: ${link}`,
      '',
      'Publish the product in Catalogue again, take it out of the bundle, or move the occasion to the interest list. The occasion\'s status never changes by itself (D135).'
    ].join('\n')
  }
}
