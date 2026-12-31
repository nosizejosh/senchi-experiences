/**
 * The platform's brand, in one place (#870, D355; D1 made it a configuration value).
 * Two settings carry the name: NUXT_PUBLIC_BRAND_NAME, and NUXT_PUBLIC_BRAND_SHORT
 * for tight places. A brand with no short form sets one value and reads as its name
 * everywhere; a later rename is two values and a redirect.
 *
 * Ask for `name` where there is room (titles, the header, receipts, JSON-LD, email)
 * and `short` where there isn't (texts, the two-step sign-in page, a badge). Never
 * write the name into code and never test which brand this is:
 * tests/unit/themes/site-brand.test.ts fails a literal anywhere else.
 *
 * On the server call siteBrand(); in pages and components useSiteBrand().
 * Hosts (Senchi Retreat) are not the platform: their name is their own data.
 */

import { isQuiet } from './occasions.ts'

/** What a message needs: a text says `short`, an email signs off with the name */
export interface BrandNames {
  name: string
  /** The short form, or the name when there is none */
  short: string
  /** The line beside the name, "Have fun" (#1117, D420); empty when there is none, and then nothing is shown. Ask taglineFor(), never this */
  tagline: string
  /** Its line on quiet occasions, "Be there"; with none, a quiet occasion shows no line, never the other one */
  quietTagline?: string
}

export interface SiteBrand extends BrandNames {
  /** The label under the home-screen icon: `short` when it fits, else the first words of the name that do */
  label: string
  /** The brand's own address, no slash at the end; empty when not set. Pages' own links use NUXT_APP_URL */
  url: string
  /** The campaign address: a redirect, never on receipts, quotes or in a canonical link */
  campaignUrl: string
  /** Who sells (NUXT_PUBLIC_SELLER_NAME, D6, D141): never filled in for it */
  seller: string
}

/** The settings, named as in Nuxt's public runtime config */
export interface BrandValues {
  brandName?: string
  brandShort?: string
  brandUrl?: string
  brandCampaignUrl?: string
  brandTagline?: string
  brandTaglineQuiet?: string
  sellerName?: string
  /** Retired: NUXT_PUBLIC_APP_NAME and NUXT_APP_NAME, read as the name for one release when brandName isn't set */
  appName?: string
}

/** The name while none is set (a laptop, a preview). A name of its own never borrows this short form. The addresses have no default: our own domain is never in code (D101) */
const DEFAULTS = { brandName: 'Show Up And Go', brandShort: 'ShowUpGo' }

/** Phones cut a longer label under the icon */
export const LABEL_MAX = 12

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()
const address = (v: unknown) => text(v).replace(/\/+$/, '')

function fitLabel(short: string, name: string): string {
  if (short.length <= LABEL_MAX) return short
  let label = ''
  for (const word of name.split(' ')) {
    const next = label ? `${label} ${word}` : word
    if (next.length > LABEL_MAX) break
    label = next
  }
  return label || name.slice(0, LABEL_MAX)
}

/** The same settings from the environment, for the server, scripts and the build */
export function brandValues(env: Record<string, string | undefined> = process.env): BrandValues {
  return {
    brandName: env.NUXT_PUBLIC_BRAND_NAME,
    brandShort: env.NUXT_PUBLIC_BRAND_SHORT,
    brandUrl: env.NUXT_PUBLIC_BRAND_URL,
    brandCampaignUrl: env.NUXT_PUBLIC_BRAND_CAMPAIGN_URL,
    brandTagline: env.NUXT_PUBLIC_BRAND_TAGLINE,
    brandTaglineQuiet: env.NUXT_PUBLIC_BRAND_TAGLINE_QUIET,
    sellerName: env.NUXT_PUBLIC_SELLER_NAME,
    appName: env.NUXT_PUBLIC_APP_NAME || env.NUXT_APP_NAME
  }
}

export function siteBrand(values: BrandValues = brandValues()): SiteBrand {
  const own = text(values.brandName) || text(values.appName)
  const name = own || DEFAULTS.brandName
  const short = text(own ? values.brandShort : DEFAULTS.brandShort) || name
  return {
    name,
    short,
    label: fitLabel(short, name),
    url: address(values.brandUrl),
    campaignUrl: address(values.brandCampaignUrl),
    tagline: text(values.brandTagline),
    quietTagline: text(values.brandTaglineQuiet),
    seller: text(values.sellerName)
  }
}

/** Where the name comes from: `set`, `retired` (the old app-name settings, for one release) or `missing` (the default) */
export function brandSource(values: BrandValues = brandValues()): 'set' | 'retired' | 'missing' {
  return text(values.brandName) ? 'set' : text(values.appName) ? 'retired' : 'missing'
}

/** The line for an occasion: a quiet one's own, or none */
export const taglineFor = (brand: Pick<BrandNames, 'tagline' | 'quietTagline'>, occasion: string): string => isQuiet(occasion) ? brand.quietTagline ?? '' : brand.tagline

/**
 * An email's last line: the name. Only good news about a trip (it's booked, it's
 * coming up) says which occasion it is for, and gets the line too (D420): "Have
 * fun" under a refund, a bill or a cancellation would read as a joke.
 */
export function brandSignOff(brand: Pick<BrandNames, 'name' | 'tagline' | 'quietTagline'>, goodNewsFor?: string | null): string {
  const line = goodNewsFor ? taglineFor(brand, goodNewsFor) : ''
  return line ? `${brand.name}: ${line}` : brand.name
}

/** The most a text's first words may take, so a long name can't push it into another part */
export const LEAD_MAX = 30

/** A text's first words: the short form; a longer one keeps the whole words that fit */
export function brandLead(brand: Pick<BrandNames, 'short'>): string {
  const { short } = brand
  if (short.length <= LEAD_MAX) return short
  const fits = short.slice(0, LEAD_MAX + 1).lastIndexOf(' ')
  return short.slice(0, fits > 0 ? fits : LEAD_MAX)
}

/** The program that wrote a calendar file (iCal PRODID): letters, digits and spaces only, so no name can break the line */
export const calendarProgram = (brand: Pick<BrandNames, 'name'>, part = '') => `-//82Brands//${[brand.name.replace(/[^\p{L}\p{N} ]/gu, ''), part].filter(Boolean).join(' ')}//EN`

/** An alert to our own team: whose it is, then what happened */
export const brandSubject = (subject: string, brand: Pick<BrandNames, 'name'> = siteBrand()) => `${brand.name}: ${subject}`

/** The name on two lines for the header, broken where the lines come out most even; a one-word name stays on one */
export function nameLines(name: string): string[] {
  const words = name.split(' ')
  if (words.length < 2) return [name]
  let best = 1
  for (let i = 1; i < words.length; i++) {
    const longest = (k: number) => Math.max(words.slice(0, k).join(' ').length, words.slice(k).join(' ').length)
    if (longest(i) < longest(best)) best = i
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')]
}
