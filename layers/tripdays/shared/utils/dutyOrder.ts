/** Who is on duty, and who is called next (#1112, D475). Pure, unit-tested; days are Ghana days */
export interface OnRoster { id: string, position: number, weekdays: number[] }

const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay()

/** The order for a day: that day's own if it has one, else everybody whose weekday it is. Someone who has left the roster is in neither */
export function dutyOrder(people: OnRoster[], day: string, own?: string[] | null): string[] {
  const here = new Set(people.map(p => p.id))
  const swapped = (own ?? []).filter((id, i, all) => here.has(id) && all.indexOf(id) === i)
  if (swapped.length) return swapped
  return [...people].filter(p => p.weekdays.includes(weekdayOf(day))).sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1)).map(p => p.id)
}

/** Whom call number `step` (0 is the first) goes to; null once everyone has been called `rounds` times */
export const dutyNext = (order: string[], rounds: number, step: number): string | null => step < order.length * rounds ? order[step % order.length]! : null

/** What a tap on I've got it in WhatsApp sends back */
export const dutyTap = (callId: string) => `duty:take:${callId}`
export const readDutyTap = (payload: string | null | undefined): string | null => /^duty:take:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(payload ?? '')?.[1] ?? null
