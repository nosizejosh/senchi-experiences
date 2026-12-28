/** What the team is told about the event log (#1035, #1036; D425, D426), in words. Counts and days, nobody's name */
export const ACTIVITY_ALERT_KINDS = ['digest', 'refunds', 'exports', 'sign_ins', 'forgets', 'gift_cards'] as const
export type ActivityAlertKind = typeof ACTIVITY_ALERT_KINDS[number]

const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' })
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`

const JUMPS: Record<string, { title: string, one: string, more: string, look: string }> = {
  refunds: { title: 'More refunds than usual', one: 'refund', more: 'refunds', look: 'Look at who asked for them and why, under Money.' },
  exports: { title: 'More downloads than usual', one: 'download', more: 'downloads', look: 'Look at who took what, under Who looked.' },
  sign_ins: { title: 'More failed sign-ins than usual', one: 'failed sign-in', more: 'failed sign-ins', look: 'Someone may be trying passwords. Look for the same hour, and for a name where there is one.' },
  forgets: { title: 'More guests forgotten than usual', one: 'guest forgotten on request', more: 'guests forgotten on request', look: 'Look at who did it, and on which bookings, under Who looked.' }
}

/** The page's address for what an alert is about, after /admin/ */
export const alertPath = (kind: string, day: string) => `82brands/system/activity?${new URLSearchParams({ ...({ refunds: { kind: 'money', q: 'refund' }, exports: { kind: 'access', q: 'export' }, sign_ins: { q: 'auth.', outcome: 'failure' }, forgets: { q: 'forgotten' }, digest: { view: 'log' } } as Record<string, Record<string, string>>)[kind], ...(kind === 'digest' ? {} : { from: day, to: day }) })}`

export function activityAlertWords(a: { kind: string, day: string, count: number, usual: number | null }): { title: string, what: string } {
  const j = JUMPS[a.kind]
  if (j) return { title: j.title, what: `${many(a.count, j.one, j.more)} on ${dayWords(a.day)}. A usual day has ${a.usual ? a.usual.toLocaleString('en-GB') : 'none'}. ${j.look}` }
  return {
    title: 'The activity log was changed',
    what: `What the site wrote on ${dayWords(a.day)} is not what is there now: ${many(a.usual ?? 0, 'event')} then, ${many(a.count, 'event')} now${a.usual === a.count ? ', at least one of them different' : ''}. Only someone with the database's own password can do this. That day is kept until someone has looked.`
  }
}
