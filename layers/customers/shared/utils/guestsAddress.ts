/**
 * The Guests page was Customers until #421 (D140): its address was
 * /admin/<host>/customers and is now /admin/<host>/guests. Bookmarks, emails
 * and the starter's links to the old address keep working.
 */

/** Where an old Customers address now lives (same host, same query), or null for any other address */
export function movedGuestsAddress(url: string): string | null {
  const m = /^\/admin\/([a-z0-9][a-z0-9-]*)\/customers\/?(\?.*)?$/.exec(url)
  return m ? `/admin/${m[1]}/guests${m[2] ?? ''}` : null
}
