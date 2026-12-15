/**
 * Where this phone's guest came from (#384, D112): the guest layout reads the
 * address once as each guest page loads, before a page can tidy its query
 * away (the planner does), and the Book sheet sends the tags with the booking.
 * Kept in localStorage under `senchi:came-from`; nothing here leaves the phone
 * except as the booking's `attribution`. Private modes and blocked storage
 * just mean nothing is kept.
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

/** On a guest page's first load: keep this link's tags if nothing current is kept */
export function rememberCameFrom(search = import.meta.client ? window.location.search : ''): void {
  if (!import.meta.client) return
  try {
    const now = new Date()
    const saved = readSaved()
    const next = nextCameFrom(saved, readAttribution(Object.fromEntries(new URLSearchParams(search))), now)
    if (next && next !== saved) localStorage.setItem(CAME_FROM_KEY, JSON.stringify(next))
    else if (!next && saved) localStorage.removeItem(CAME_FROM_KEY)
  }
  catch { /* storage blocked: nothing kept */ }
}

/** The tags a booking sends now, or null */
export function cameFromNow(): Attribution | null {
  if (!import.meta.client) return null
  return cameFromTags(readSaved(), new Date())
}
