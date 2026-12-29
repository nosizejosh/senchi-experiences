/**
 * System → Activity (#1036, D426): what a person pastes pulls the right
 * story, a jump is a jump, and every organisation's log is read by a
 * sys-admin alone, and taken away only with two-step sign-in and a reason.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SYSTEM_GROUPS } from '../../../layers/shared/app/utils/systemPages'
import { ACTIVITY_ALERT_KINDS, activityAlertWords, alertPath } from '../../../layers/activity/shared/utils/activityAlerts'
import { activityWords } from '../../../layers/activity/shared/utils/activityWords'
import { ACTIVITY_ALERT_DEFAULTS, jumpAt } from '../../../layers/activity/shared/utils/activityRules'
import { storyKey } from '../../../layers/activity/shared/utils/platformActivity'

const root = join(__dirname, '../../..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')

describe('what someone pastes', () => {
  it.each([
    ['SNCH-7KQ2MD', 'booking', 'SNCH-7KQ2MD'],
    [' snch-7kq2md ', 'booking', 'SNCH-7KQ2MD'],
    ['Booking SNCH-7KQ2MD (Kwame)', 'booking', 'SNCH-7KQ2MD'],
    ['SNCH-7KQ2MD-1', 'payment', 'SNCH-7KQ2MD-1'],
    ['ref: snch-7kq2md-p2-1.', 'payment', 'SNCH-7KQ2MD-P2-1'],
    ['SNCH-7KQ2MD-1-GC', 'payment', 'SNCH-7KQ2MD-1-GC'],
    ['gc-1a2b3c4d-1', 'payment', 'GC-1A2B3C4D-1'],
    ['#4099260516', 'number', '4099260516'],
    ['01A2B3C4-d5e6-7f80-9a0b-1c2d3e4f5a6b', 'id', '01a2b3c4-d5e6-7f80-9a0b-1c2d3e4f5a6b'],
    ['7KQ2MD', 'words', '7KQ2MD'],
    ['PO-20270104-01', 'words', 'PO-20270104-01'],
    ['Dodi World', 'words', 'Dodi World'],
    ['refund', 'words', 'refund'],
    ['1234', 'words', '1234']
  ])('%s', (typed, kind, value) => expect(storyKey(typed)).toEqual({ kind, value }))
})

describe('a jump', () => {
  it('is three usual days, and never fewer than the least', () => {
    expect([0, 1, 2, 10].map(usual => jumpAt('refunds', usual, ACTIVITY_ALERT_DEFAULTS))).toEqual([5, 5, 6, 30])
    expect(jumpAt('sign_ins', 0.5, { ...ACTIVITY_ALERT_DEFAULTS, times: 5 })).toBe(20)
  })

  it('says how many, how many is usual, and opens on those lines', () => {
    expect(activityAlertWords({ kind: 'refunds', day: '2027-03-06', count: 14, usual: 2 })).toEqual({ title: 'More refunds than usual', what: '14 refunds on Saturday, 6 March 2027. A usual day has 2. Look at who asked for them and why, under Money.' })
    expect(activityAlertWords({ kind: 'sign_ins', day: '2027-03-06', count: 20, usual: 0 }).what).toContain('A usual day has none.')
    expect(alertPath('exports', '2027-03-06')).toBe('82brands/system/activity?kind=access&q=export&from=2027-03-06&to=2027-03-06')
    // Better-Auth writes auth.sign-in.email, whose words are Sign-in: the link looks for the action
    expect(alertPath('sign_ins', '2027-03-06')).toContain('q=auth.&outcome=failure')
    expect(alertPath('digest', '2027-03-06')).toBe('82brands/system/activity?view=log')
  })

  it('every kind but the gift cards\' own has words of its own', () => {
    const titles = ACTIVITY_ALERT_KINDS.filter(k => k !== 'gift_cards').map(kind => activityAlertWords({ kind, day: '2027-03-06', count: 9, usual: 1 }).title)
    expect(new Set(titles).size).toBe(titles.length)
  })
})

describe('in words', () => {
  const ts: string[] = []
  const walk = (d: string) => { for (const n of readdirSync(join(root, d))) { const p = `${d}/${n}`; if (statSync(join(root, p)).isDirectory()) walk(p); else if (n.endsWith('.ts')) ts.push(p) } }
  walk('layers')
  walk('server')
  const words = read('layers/activity/shared/utils/activityWords.ts')

  it('every action the code writes by name has words of its own: a sign-in once read "Email"', () => {
    const written = new Set(ts.filter(f => f.includes('server/')).flatMap(f => [...read(f).matchAll(/\baction: '([a-z_]+\.[a-z_.-]+)'/g)].map(m => m[1]!)))
    expect(written.size).toBeGreaterThan(150)
    expect([...written].filter(a => !words.includes(`'${a}'`)).sort()).toEqual([])
  })
  it('and sign-in\'s own, named by Better-Auth\'s addresses', () => expect(['auth.sign-in.email', 'auth.two-factor.verify-totp'].map(a => activityWords(a))).toEqual(['Sign-in', 'Two-step code']))
})

describe('whose it is to read', () => {
  const files: string[] = []
  const walk = (d: string) => { for (const n of readdirSync(join(root, d))) { const p = `${d}/${n}`; if (statSync(join(root, p)).isDirectory()) walk(p); else if (n.endsWith('.ts')) files.push(p) } }
  walk('layers')
  walk('server')

  it('only System\'s own routes read the platform\'s feed, each after checking for a sys-admin', () => {
    const readers = files.filter(f => /platformFeed\(/.test(read(f)) && !f.endsWith('utils/platformFeed.ts'))
    expect(readers.sort()).toEqual(['layers/activity/server/api/admin/activity/export.post.ts', 'layers/activity/server/api/admin/activity/index.get.ts'])
    for (const f of files.filter(f => f.startsWith('layers/activity/server/api/admin/'))) expect(read(f), f).toMatch(/defineEventHandler\(async \(event\) => \{\n {2}(?:const \w+ = )?await require(?:SysAdmin|MoneyAdmin)\(event\)/)
  })

  it('the file needs two-step sign-in and a reason, and is given only once the line about it is kept', () => {
    const f = read('layers/activity/server/api/admin/activity/export.post.ts')
    expect(f).toMatch(/await requireMoneyAdmin\(event\)[\s\S]*Say why[\s\S]*const kept = await trace\([\s\S]*if \(!kept\) throw[\s\S]*text\/csv/)
  })

  it('is in System\'s own pages', () => expect(SYSTEM_GROUPS.flatMap(g => g.pages).filter(p => p.path === 'activity')).toHaveLength(1))
})
