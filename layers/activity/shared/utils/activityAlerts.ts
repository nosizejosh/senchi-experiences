/** What the team is told about the event log (#1035, D425), in words. Counts and days, nobody's name */
export const ACTIVITY_ALERT_KINDS = ['digest', 'refunds', 'exports', 'sign_ins', 'forgets', 'gift_cards'] as const
export type ActivityAlertKind = typeof ACTIVITY_ALERT_KINDS[number]

const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' })
const events = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`

export function activityAlertWords(a: { kind: string, day: string, count: number, usual: number | null }): { title: string, what: string } {
  return {
    title: 'The activity log was changed',
    what: `What the site wrote on ${dayWords(a.day)} is not what is there now: ${events(a.usual ?? 0)} then, ${events(a.count)} now${a.usual === a.count ? ', at least one of them different' : ''}. Only someone with the database's own password can do this. That day is kept until someone has looked.`
  }
}
