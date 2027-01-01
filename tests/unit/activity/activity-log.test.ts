/**
 * The event log kept as it was written (#1035, D425): the trigger's floors and
 * the settings' are the same, money is never filed under a kind that goes
 * sooner, every way to look or download is an event, and nothing but the
 * nightly job can say the word that lets a row go.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { ACTIVITY_KINDS, activityFacts, activityKind, activityPartnerSees, activitySubject } from '../../../layers/activity/shared/utils/activity'
import { ACTIVITY_CLASSES, ACTIVITY_FLOORS, ACTIVITY_KEEP_DEFAULTS, ACTIVITY_KEEP_RULES, activityClass, goesOn, monthsKept } from '../../../layers/activity/shared/utils/activityRules'
import { activityAlertWords } from '../../../layers/activity/shared/utils/activityAlerts'
import { lookAt, LOOKS } from '../../../layers/activity/server/utils/looks'
import { isStaffRoute } from '../../../layers/activity/server/utils/traceContext'
import { checkRules, type NumberField } from '../../../layers/shared/shared/utils/ruleSettings'

vi.mock('../../../server/utils/db-admin', () => ({ getAdminDB: () => { throw new Error('no database here') } }))
vi.mock('../../../server/utils/ruleSettings', () => ({ rulesNow: async () => ({ lookMinutes: 60 }) }))

const root = join(__dirname, '../../..')
const migrations = join(root, 'supabase/migrations')
const migrationWith = (words: string) => readdirSync(migrations).filter(f => f.endsWith('.sql')).map(f => readFileSync(join(migrations, f), 'utf8')).filter(t => t.includes(words)).at(-1) ?? ''
const files = (...dirs: string[]) => {
  const out: string[] = []
  const walk = (d: string) => {
    let names: string[]
    try { names = readdirSync(d) }
    catch { return }
    for (const n of names) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.ts$/.test(n)) out.push(p.replace(/\\/g, '/'))
    }
  }
  dirs.forEach(d => walk(join(root, d)))
  return out
}
const server = files('server', ...readdirSync(join(root, 'layers')).flatMap(l => [`layers/${l}/server`, `layers/${l}/shared`]))

describe('how long', () => {
  const trigger = migrationWith('FUNCTION "public"."activity_event_kept"')

  it('the trigger holds the same floors as the settings, whatever a setting says', () => {
    const [, money, access, rest] = /WHEN 'money' THEN interval '(\d+) years' WHEN 'access' THEN interval '(\d+) months' ELSE interval '(\d+) months'/.exec(trigger)!
    expect({ money: Number(money) * 12, access: Number(access), rest: Number(rest) }).toEqual(ACTIVITY_FLOORS)
    const min = (k: string) => (ACTIVITY_KEEP_RULES.fields.find(f => f.key === k) as NumberField).min
    expect({ money: min('moneyMonths'), access: min('accessMonths'), rest: min('restMonths') }).toEqual(ACTIVITY_FLOORS)
  })

  it('as Josh chose on 27 December: money seven years and never under six, who looked twelve months, the rest twenty-four', () => {
    expect(ACTIVITY_CLASSES.map(c => monthsKept(ACTIVITY_KEEP_DEFAULTS, c))).toEqual([84, 12, 24])
    expect(checkRules(ACTIVITY_KEEP_RULES, { ...ACTIVITY_KEEP_DEFAULTS, moneyMonths: 71 })).toEqual({ error: expect.stringContaining('72 months') })
    expect(checkRules(ACTIVITY_KEEP_RULES, { ...ACTIVITY_KEEP_DEFAULTS, moneyMonths: 72 })).toHaveProperty('settings')
  })

  it('every kind has one class', () => expect(ACTIVITY_KINDS.map(k => [k, activityClass(k)]).filter(([k, c]) => k !== c).every(([, c]) => c === 'rest')).toBe(true))

  it('a day goes once the whole of it is past, and never early when a month is short', () => {
    expect(goesOn('2026-12-27', 84).toISOString()).toBe('2033-12-28T00:00:00.000Z')
    expect(goesOn('2028-02-28', 12).toISOString()).toBe('2029-03-01T00:00:00.000Z')
    expect(goesOn('2027-01-30', 1).toISOString()).toBe('2027-03-03T00:00:00.000Z')
  })
})

describe('money is kept as money', () => {
  // An amount said, not money moved: the payment, refund, invoice or payout it leads to has its own event
  const SAID = ['booking.company_removed', 'booking.company_set', 'booking.date_changed', 'booking.in_stay_refused', 'booking.quoted', 'booking.requoted', 'booking.submitted', 'booking.weather_change_asked',
    'company.added', 'company.saved', 'group.budget_cleared', 'group.budget_set', 'pipeline.draft_written', 'pipeline.lead_added', 'pipeline.lead_won', 'sponsor.put_on']

  const withAmount = new Map<string, string>()
  for (const f of server) {
    const text = readFileSync(f, 'utf8')
    if (!/trace\(/.test(text)) continue
    const visit = (n: ts.Node) => {
      if (ts.isObjectLiteralExpression(n)) {
        const of = (k: string) => n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === k)?.initializer
        const action = of('action')
        if (action && /Pesewas/.test(n.getText())) for (const m of action.getText().matchAll(/'([a-z_]+\.[a-z_.]+)'/g)) withAmount.set(m[1]!, activityKind(m[1]!))
      }
      ts.forEachChild(n, visit)
    }
    visit(ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true))
  }

  it('finds the actions that say an amount', () => expect(withAmount.size).toBeGreaterThan(40))

  it('each is under Money, or is on the list of those that only say a price', () => {
    expect([...withAmount].filter(([a, k]) => k !== 'money' && !SAID.includes(a) && !/\.export$/.test(a)).map(([a]) => a).sort()).toEqual([])
  })
  it('and the list has no more than there are', () => expect(SAID.filter(a => !withAmount.has(a) || withAmount.get(a) === 'money')).toEqual([]))
})

describe('who looked', () => {
  const id = '01a2b3c4-d5e6-7f80-9a0b-1c2d3e4f5a6b'

  it('a guest\'s details, a file and each download, by address', () => {
    const said = (m: string, p: string) => lookAt(m, p)?.event
    expect(said('GET', '/api/host/senchi/bookings/snch-7kq2md')).toEqual({ action: 'booking.contact_opened', subject: { type: 'booking', id: 'SNCH-7KQ2MD' } })
    expect(said('GET', '/api/host/senchi/guests?q=0240000042&page=2')).toEqual({ action: 'guest.list_read', subject: { type: 'organization', id: 'senchi' } })
    expect(said('GET', `/api/partner/dodi-world/lines/${id}/contact`)?.subject).toEqual({ type: 'booking_line', id })
    expect(said('GET', `/api/org/files/${id}?slug=senchi`)?.action).toBe('file.opened')
    expect(said('GET', '/api/host/senchi/invoices/inv-2027-0001')?.subject).toEqual({ type: 'invoice', id: 'INV-2027-0001' })
    expect(said('GET', '/api/host/senchi/reports/monthly?from=2027-01&to=2027-03&format=csv')?.facts).toEqual({ from: '2027-01-01', to: '2027-03-01' })
  })

  it('as the router reads an address: a slash at the end, or a second question mark, hides nothing', () => {
    expect(lookAt('GET', '/api/host/senchi/bookings/SNCH-7KQ2MD/')?.event.action).toBe('booking.contact_opened')
    expect(lookAt('GET', '/api/host/senchi/reports/monthly?from=2027-01&to=2027-01&x=?&format=csv')?.event.action).toBe('report.exported')
  })

  it('a business whose address starts with a digit is found, and a number never is', () => {
    expect(activitySubject('organization', '4syte-lodge').id).toBe('4syte-lodge')
    for (const v of ['0240000042', '024-000-0042', '+233240000042', 'Ama Mensah', 'ama@gmail.com']) expect(activitySubject('organization', v).id, v).toBeNull()
  })

  it('not a page that shows no one, nor another method', () => {
    for (const [m, p] of [['GET', '/api/host/senchi/bookings'], ['GET', '/api/host/senchi/bookings/SNCH-7KQ2MD/move'], ['POST', '/api/host/senchi/bookings/SNCH-7KQ2MD'], ['GET', '/api/host/senchi/reports/monthly?from=2027-01&to=2027-03'], ['GET', '/api/org/files?slug=senchi'], ['DELETE', `/api/org/files/${id}?slug=senchi`]]) expect(lookAt(m!, p!), `${m} ${p}`).toBeNull()
  })

  it('what was typed in a search or an address never reaches the event', () => {
    for (const p of ['/api/host/senchi/guests?q=Ama%20Mensah', '/api/host/senchi/payouts/statement?partner=Ama%20Mensah&month=%2B233240000042']) {
      const e = lookAt('GET', p)!.event
      expect(JSON.stringify([e.action, e.subject, activityFacts(e.facts).facts])).not.toMatch(/Mensah|0240000042|233240000042/)
    }
  })

  it('each is under Who looked, whoever reads it, and has words', () => {
    const words = readFileSync(join(root, 'layers/activity/shared/utils/activityWords.ts'), 'utf8')
    for (const l of LOOKS) {
      const { action } = l.event(['', 'a', 'b', 'c'], new URLSearchParams())
      expect(activityKind(action), action).toBe('access')
      expect(words, action).toContain(`'${action}': '`)
    }
    expect(activityPartnerSees('booking.contact_opened')).toBe(true)
  })

  it('and each is an address where somebody signed in is known: anywhere else a look has nobody\'s name, so nothing is written', () => {
    expect(LOOKS.map(l => String(l.path).replace(/^\/\^|\\/g, '')).filter(p => !isStaffRoute(p))).toEqual([])
  })

  // A staff route's address, from its file: [slug] is anything
  const routeOf = (f: string) => {
    const m = /\/server\/api\/(.+?)(?:\/index)?\.(get|post)\.ts$/.exec(f)
    return m ? { method: m[2]!.toUpperCase(), path: `/api/${m[1]!.replace(/\[[^\]]+\]/g, 'x')}` } : null
  }
  /** Writes its own event, or has nothing about anyone in it */
  const OWN = ['/api/org/activity', '/api/admin/activity/export', '/api/admin/lab/pay', '/api/admin/atlas/export', '/api/admin/content-queue/items/x/picture', '/api/partner/x/launch-kit/picture', '/api/admin/vehicles/papers/x/file']

  it('a new route of staff\'s that sends a file is an event too', () => {
    const senders = server.filter(f => /content-disposition/i.test(readFileSync(f, 'utf8'))).map(routeOf).filter(r => r && /^\/api\/(?:host|partner|admin|org)\//.test(r.path)) as Array<{ method: string, path: string }>
    expect(senders.length).toBeGreaterThan(8)
    expect(senders.filter(r => !OWN.includes(r.path) && !lookAt(r.method, `${r.path}?format=csv`)).map(r => r.path)).toEqual([])
  })

  it('and each address in the list is a route there is', () => {
    const routes = server.map(routeOf).filter(r => r !== null)
    expect(LOOKS.filter(l => !routes.some(r => r.method === l.method && l.path.test(r.path))).map(l => String(l.path))).toEqual([])
  })
})

describe('the team is told', () => {
  it('which day, how many then and now, and nobody\'s name', () => {
    expect(activityAlertWords({ kind: 'digest', day: '2026-12-27', count: 11, usual: 12 }).what).toContain('Sunday, 27 December 2026 is not what is there now: 12 events then, 11 events now.')
    expect(activityAlertWords({ kind: 'digest', day: '2026-12-27', count: 1, usual: 1 }).what).toContain('1 event then, 1 event now, at least one of them different.')
  })
})
