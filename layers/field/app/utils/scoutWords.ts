/** "today", "yesterday", "5 days ago", then "3 Dec": the days are Ghana's, the phone's own `today` as 2026-12-28 */
export function agoWords(iso: string, today: string): string {
  const n = Math.max(0, Math.round((Date.parse(today) - Date.parse(iso.slice(0, 10))) / 86_400_000))
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : `on ${formatDate(new Date(iso), { day: 'numeric', month: 'short', timeZone: 'UTC' })}`
}
