/**
 * The dates data is kept to (#433, D134; #133, D210). How long is a setting
 * (System → Guests and data, `retentionRules.ts`, #664, D282); these are the
 * calendar sums, each told the months to use.
 */

/** The first day still kept: anything whose last day is before it is old enough (a date, YYYY-MM-DD) */
export function retentionCutoff(today: string, months: number): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  const back = new Date(Date.UTC(y, m - 1 - months, 1))
  // The same day of the month, or the month's last day (29 Feb 2028 → 28 Feb 2026)
  const last = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0)).getUTCDate()
  back.setUTCDate(Math.min(d, last))
  return back.toISOString().slice(0, 10)
}

/**
 * Whether one guest is old enough to forget: nothing of theirs is still to
 * come or has a refund on its way, and everything they did (a trip's last
 * day, or a sign-up) is past the months it was given under. Their other phone
 * numbers and emails count too, so booking again under either keeps both.
 */
export function oldEnough(did: Array<{ day: string, live: boolean, months: number }>, today: string): boolean {
  return did.length > 0 && did.every(d => !d.live && d.day < retentionCutoff(today, d.months))
}

/** The day an album is destroyed after: the trip's last day (YYYY-MM-DD) plus the album's months, or that month's last day (31 Jan 2027 and 13 → 29 Feb 2028) */
export function memoryKeptUntil(lastDay: string, months: number): string {
  const [y, m, d] = lastDay.split('-').map(Number) as [number, number, number]
  const fwd = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(fwd.getUTCFullYear(), fwd.getUTCMonth() + 1, 0)).getUTCDate()
  fwd.setUTCDate(Math.min(d, last))
  return fwd.toISOString().slice(0, 10)
}

/** Whether an album is past its day: destroyed from the day after `memoryKeptUntil` (a date, YYYY-MM-DD) */
export function memoryExpired(lastDay: string, today: string, months: number): boolean {
  return today > memoryKeptUntil(lastDay, months)
}
