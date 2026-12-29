/**
 * Where this phone's guest came from (#384, D112): the guest layout reads the
 * address once as each guest page loads, before a page can tidy its query
 * away (the planner does), and the Book sheet sends the tags with the booking.
 * Kept in localStorage under `senchi:came-from`; the tags leave the phone only
 * as the booking's `attribution`. A visit from an AI assistant also sends the
 * assistant's name, once a tab, to be counted by month (#122, D113). Private
 * modes and blocked storage just mean nothing is kept.
 */
function readSaved(): CameFrom | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CAME_FROM_KEY) ?? 'null') as CameFrom | null
    return raw && typeof raw === 'object' ? raw : null
  }
  catch {
    return null
  }
}

const AI_COUNTED = 'senchi:ai-visit'

/**
 * On a guest page's first load: keep this link's tags if nothing current is kept.
 * A visit from an AI assistant (#122, D113) counts as its source, medium `ai`,
 * when the link has no tags of its own, and is counted once a tab.
 */
export function rememberCameFrom(search = import.meta.client ? window.location.search : '', referrer = import.meta.client ? document.referrer : '', days = CAME_FROM_DAYS): void {
  if (!import.meta.client) return
  try {
    const now = new Date()
    const saved = readSaved()
    const query = Object.fromEntries(new URLSearchParams(search))
    const assistant = aiReferral({ utmSource: query.utm_source, referrer })
    const read = withAssistant(readAttribution(query), assistant)
    if (assistant && !sessionStorage.getItem(AI_COUNTED)) {
      sessionStorage.setItem(AI_COUNTED, '1')
      navigator.sendBeacon?.('/api/visits/ai', new Blob([JSON.stringify({ assistant })], { type: 'application/json' }))
    }
    const next = nextCameFrom(saved, read, now, days)
    if (next && next !== saved) localStorage.setItem(CAME_FROM_KEY, JSON.stringify(next))
    else if (!next && saved) localStorage.removeItem(CAME_FROM_KEY)
  }
  catch { /* storage blocked: nothing kept */ }
}

/**
 * A tour organiser's page was opened (#992, D429): bookings from this phone are
 * theirs from now, as by an affiliate's link. A partner's or another
 * organiser's link that still counts keeps its place; a plain tag gives way.
 */
export function rememberOrganiser(ref: string): void {
  try {
    const now = new Date()
    const saved = readSaved()
    if (cameFromCurrent(saved, now, linkDaysKept()) && saved.medium === 'partner') return
    localStorage.setItem(CAME_FROM_KEY, JSON.stringify({ source: ref, medium: 'partner', campaign: null, at: now.toISOString() } satisfies CameFrom))
  }
  catch { /* storage blocked: nothing kept */ }
}

/** The tags a booking sends now, with how many days ago the link was clicked, or null */
export function cameFromNow(days = linkDaysKept()): (Attribution & { days: number }) | null {
  if (!import.meta.client) return null
  return cameFromTags(readSaved(), new Date(), days)
}

/** The link window the guest layout read from the settings (#62, D171) */
function linkDaysKept(): number {
  const d = useState<number>('link-days').value
  return Number.isInteger(d) && d > 0 ? d : CAME_FROM_DAYS
}
