/** Which of a trip's reminders is due (#43, D281). Pure and unit-tested; days are Ghana days */
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/**
 * `first` from its day until the second's, `second` from its day until the
 * day before the trip: a day the server was down is caught up. A trip booked
 * once a reminder's day had come has just been confirmed, so that one is
 * left out.
 */
export function reminderDue(t: { today: string, on: string, bookedOn: string, first: number, second: number }): 'first' | 'second' | null {
  const left = days(t.today, t.on)
  const booked = days(t.bookedOn, t.on)
  if (left < 1) return null
  if (left <= t.second) return booked > t.second ? 'second' : null
  return left <= t.first && booked > t.first ? 'first' : null
}

/** Which of a run's parts are open now: the day's hours for reminders, and covers that can wait for them */
export const inDaylight = (minute: number, hours: { pushFrom: number, pushUntil: number }) => minute >= hours.pushFrom && minute < hours.pushUntil

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** The morning message: from its time, or `lead` minutes before the day starts when that is earlier, until it starts */
export function morningDue(t: { minute: number, starts: string | null, from: number, lead: number, until: number }): boolean {
  const start = t.starts ? toMinutes(t.starts) : null
  const from = start === null ? t.from : Math.max(0, Math.min(t.from, start - t.lead))
  return t.minute >= from && t.minute < (start ?? t.until)
}
