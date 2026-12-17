/**
 * How long a guest's personal fields are kept (#433, D134; TRD Data
 * protection): 24 months after their last trip or sign-up, unless they book
 * or sign up again. Proposed in the TRD; the accountant is to confirm the
 * period for tax records. A change is a pull request here, with the privacy
 * notice (its wording version, D133) and D134.
 */
export const GUEST_RETENTION_MONTHS = 24

/** The first day still kept: anything whose last day is before it is old enough (a date, YYYY-MM-DD) */
export function retentionCutoff(today: string, months = GUEST_RETENTION_MONTHS): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  const back = new Date(Date.UTC(y, m - 1 - months, 1))
  // The same day of the month, or the month's last day (29 Feb 2028 → 28 Feb 2026)
  const last = new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0)).getUTCDate()
  back.setUTCDate(Math.min(d, last))
  return back.toISOString().slice(0, 10)
}

/**
 * Whether one guest is old enough to forget: none of their bookings is still
 * to come or has a refund on its way, and the last thing they did (a trip's
 * last day, or a sign-up) is before the cutoff. Their other phone numbers and
 * emails count too, so booking again under either keeps both.
 */
export function oldEnough(activity: { lastDays: string[], signupDays: string[], live: boolean }, cutoff: string): boolean {
  if (activity.live) return false
  const days = [...activity.lastDays, ...activity.signupDays]
  return days.length > 0 && days.every(d => d < cutoff)
}

/**
 * How long a group trip's album is kept (#133, D210): until this many months
 * after the trip's last day, so the first anniversary's reminder finds it and
 * there is a month to save everything. Then every item is destroyed for good
 * (not anonymised: a photo is no accounting record). Proposed, like the 24
 * months: a change is a pull request here, with the privacy notice (its
 * wording version, D133) and D210.
 */
export const MEMORY_RETENTION_MONTHS = 13

/** The day an album is destroyed after: the trip's last day (YYYY-MM-DD) plus 13 months, or that month's last day (31 Jan 2027 → 29 Feb 2028) */
export function memoryKeptUntil(lastDay: string, months = MEMORY_RETENTION_MONTHS): string {
  const [y, m, d] = lastDay.split('-').map(Number) as [number, number, number]
  const fwd = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(fwd.getUTCFullYear(), fwd.getUTCMonth() + 1, 0)).getUTCDate()
  fwd.setUTCDate(Math.min(d, last))
  return fwd.toISOString().slice(0, 10)
}

/** Whether an album is past its day: destroyed from the day after `memoryKeptUntil` (a date, YYYY-MM-DD) */
export function memoryExpired(lastDay: string, today: string): boolean {
  return today > memoryKeptUntil(lastDay)
}
