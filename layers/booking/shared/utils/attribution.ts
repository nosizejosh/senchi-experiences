/**
 * Where a guest came from (#275, D100): read from the link they arrived by
 * (`utm_source`, `utm_medium`, `utm_campaign`, or a partner's `?ref=<slug>`),
 * kept with the plan on the phone and saved with the booking. Tags only,
 * never personal data: anything that looks like an email address or a phone
 * number is dropped, and every value is a short lower-case tag.
 *
 * Shared, so the guest screens read links with `readAttribution()` and the
 * server cleans what it is sent with `cleanAttribution()`: the same rule both
 * sides. A bad tag never stops a booking; it is just not kept.
 */
export interface Attribution {
  source: string | null
  medium: string | null
  campaign: string | null
}

/** A tag as stored: lower case, letters, digits and . _ -, at most 60. Null for anything personal or empty */
export function cleanTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  // An email address, or nine or more digits once spaces and punctuation are taken out (a phone number however it is
  // written): personal, so dropped. A date in a campaign (2026-12-15) keeps its eight digits; longer runs of digits go too
  if (!s || s.length > 120 || s.includes('@') || /\d{9,}/.test(s.replace(/[^0-9a-z]/gi, ''))) return null
  const tag = s.toLowerCase().replace(/[\s+]+/g, '-').replace(/[^a-z0-9._-]/g, '').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60)
  return tag || null
}

/** Cleans what a request says; null when nothing usable is left */
export function cleanAttribution(a: Partial<Record<keyof Attribution, unknown>> | null | undefined): Attribution | null {
  if (!a || typeof a !== 'object') return null
  const out = { source: cleanTag(a.source), medium: cleanTag(a.medium), campaign: cleanTag(a.campaign) }
  return out.source || out.medium || out.campaign ? out : null
}

/**
 * From a page's query: the utm tags, or a partner's link (`?ref=dodi-world`
 * reads as source dodi-world, medium partner). Null when the link carries
 * none, so the phone keeps what it had (the first link that brought them).
 */
export function readAttribution(query: Record<string, unknown>): Attribution | null {
  const one = (v: unknown) => Array.isArray(v) ? v[0] : v
  const ref = cleanTag(one(query.ref))
  return cleanAttribution({
    source: one(query.utm_source) ?? (ref ?? undefined),
    medium: one(query.utm_medium) ?? (ref ? 'partner' : undefined),
    campaign: one(query.utm_campaign)
  })
}
