import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { appManifest, appStartsEmpty, pageManifest } from '../../../layers/themes/shared/utils/appManifest'
import { canKeep, KEEP_DEFAULTS, keepAnswers, mayOffer, POCKET_TO, pocketAfter, readPocket } from '../../../layers/themes/shared/utils/keepOnPhone'

/** "Keep it on your phone" (#980, D389): when the app is offered, and what it opens on */
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0'
const WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36'
const BOOKING = '/booking/SNCH-7KQ2MD?token=1799999999.aB_-9'

describe('when the app is offered', () => {
  it('on a phone whose browser can add it: not a laptop, and not the browser inside an app', () => {
    expect([ANDROID, IPHONE].map(canKeep)).toEqual([true, true])
    expect([IPAD, MAC_CHROME, WINDOWS, INSTAGRAM, WEBVIEW, ''].map(canKeep)).toEqual([false, false, false, false, false, false])
  })
  it('until Not now, on a plan and a booking apart; not again by default, or after the days System gives', () => {
    const on = (kind: 'plan' | 'trip', answers = {}, rules = KEEP_DEFAULTS, today = '2027-01-31') => mayOffer(kind, rules, answers, today)
    expect([on('plan'), on('trip')]).toEqual([true, true])
    expect([on('plan', { plan: '2026-12-26' }), on('trip', { plan: '2026-12-26' })]).toEqual([false, true])
    const again = { offer: 'both', againDays: 30 }
    expect([on('trip', { trip: '2027-01-02' }, again), on('trip', { trip: '2027-01-01' }, again)]).toEqual([false, true])
  })
  it('never where the app already is, and where System says', () => {
    expect(mayOffer('trip', { offer: 'both', againDays: 1 }, { app: true }, '2027-01-31')).toBe(false)
    const says = (offer: string) => (['plan', 'trip'] as const).map(k => mayOffer(k, { offer, againDays: 0 }, {}, '2027-01-31'))
    expect([says('both'), says('booked'), says('no')]).toEqual([[true, true], [false, true], [false, false]])
  })
  it('reads only what belongs in the cookie', () => {
    expect(keepAnswers({ plan: '2026-12-26', trip: 'soon', app: 'yes', more: 1 })).toEqual({ plan: '2026-12-26' })
    for (const x of [null, undefined, 'x', 3, []]) expect(keepAnswers(x)).toEqual({})
  })
})

describe('what the app opens on', () => {
  const source = readFileSync(resolve(__dirname, '../../../public/open.js'), 'utf8')
  /** Run the page the app starts on, with this note on the phone */
  const opens = (note: string | null, broken = false): string => {
    let to = ''
    vm.runInNewContext(source, { JSON, Date, localStorage: { getItem: () => { if (broken) throw new Error('storage off'); return note } }, location: { replace: (x: string) => { to = x } } })
    return to
  }
  const note = (to: string, until = '2099-01-01') => JSON.stringify({ to, until })
  const PLACES = { yes: ['/plan/lake-day-out', '/plan/lake-day-out?own=celebrating', BOOKING], no: ['https://example.com/', '//example.com', '/admin', '/plan/x/../../admin', '/plan/lake-day-out?with=a', '/booking/SNCH-7KQ2MD', `${BOOKING}&next=//example.com`, 'javascript:alert(1)', `${BOOKING}\n//x`] }

  it('a plan or a booking, until its day; anything else opens the home page', () => {
    for (const to of PLACES.yes) expect(opens(note(to)), to).toBe(to)
    for (const to of PLACES.no) expect(opens(note(to)), to).toBe('/?source=app')
    expect(opens(note(BOOKING, '2020-01-01'))).toBe('/?source=app')
    expect([opens(null), opens('{'), opens('3'), opens(note(BOOKING), true)]).toEqual(Array(4).fill('/?source=app'))
  })
  it('the pages of the site read the note the same way', () => {
    expect(source).toContain(`/${POCKET_TO.source}/`)
    for (const to of [...PLACES.yes, ...PLACES.no]) expect(readPocket(note(to), '2026-12-26')?.to ?? '/?source=app', to).toBe(opens(note(to)))
    expect(readPocket(note(BOOKING, '2026-12-26'), '2026-12-26')).not.toBeNull()
    expect(readPocket(note(BOOKING, '2026-12-25'), '2026-12-26')).toBeNull()
  })
})

describe('which trip the app opens on, as each booking\'s page is opened', () => {
  const trip = (code: string, until: string, token = 'a.b') => ({ to: `/booking/${code}?token=${token}`, until })
  const after = (kept: ReturnType<typeof trip> | null, t: ReturnType<typeof trip>, booked = true) => pocketAfter(kept, t, booked, '2026-12-26')
  const june = trip('SNCH-JUNE22', '2027-06-01')
  const jan = trip('SNCH-JAN222', '2027-01-10')
  it('the soonest one, whichever page was opened last; a trip replaces a plan', () => {
    expect([after(null, june), after(june, jan), after(jan, june)]).toEqual([june, jan, jan])
    expect(after({ to: '/plan/lake-day-out', until: '2026-12-30' }, june)).toEqual(june)
  })
  it('not one that is over: opening last month\'s trip to rate it leaves the next one there', () => {
    expect(after(jan, trip('SNCH-PAST22', '2026-11-20'))).toEqual(jan)
    expect(after(null, trip('SNCH-PAST22', '2026-11-20'))).toBeNull()
  })
  it('follows a trip that moved, and drops one called off, though its link was signed again', () => {
    const moved = trip('SNCH-JAN222', '2027-02-20', 'c.d')
    expect(after(jan, moved)).toEqual(moved)
    expect([after(jan, moved, false), after(june, moved, false)]).toEqual([null, june])
  })
})

describe('the manifests', () => {
  const brand = { ...{ name: 'Harbour Days Out', short: 'HarbourDays', label: 'HarbourDays', url: '', campaignUrl: '', tagline: '' } } as Parameters<typeof appManifest>[0]
  it('the app starts at one address for everyone: Chrome sends it to Google, so it never holds a booking\'s link', () => {
    expect(appManifest(brand).start_url).toBe('/open.htm')
    expect(JSON.stringify(appManifest(brand))).not.toMatch(/token|booking/)
  })
  it('Apple\'s browsers get one with no start address, so the icon opens the page it was added from; nobody else does', () => {
    expect(pageManifest(brand)).not.toHaveProperty('start_url')
    // A booking may be a funeral's: its manifest never says the line (D420)
    expect([appManifest({ ...brand!, tagline: 'Have fun' }).description, pageManifest({ ...brand!, tagline: 'Have fun' }).description].map(d => d.includes('Have fun'))).toEqual([true, false])
    expect(pageManifest(brand)).toMatchObject({ id: '/', name: 'Harbour Days Out', display: 'standalone' })
    expect([IPHONE, IPAD, INSTAGRAM].map(appStartsEmpty)).toEqual([true, true, true])
    expect([ANDROID, MAC_CHROME, WINDOWS].map(appStartsEmpty)).toEqual([false, false, false])
  })
})
