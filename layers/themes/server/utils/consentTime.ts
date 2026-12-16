/**
 * The consent time: the phone's, when it is within the last day (a sign-up kept
 * offline is sent for up to a day, D150) and not ahead of us; otherwise now
 */
export function consentTime(agreedAt: string | undefined, now = new Date()) {
  const t = agreedAt ? Date.parse(agreedAt) : Number.NaN
  return Number.isFinite(t) && t <= now.getTime() + 5 * 60_000 && t >= now.getTime() - 24 * 3600_000 ? new Date(Math.min(t, now.getTime())) : now
}
