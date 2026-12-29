import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { modeNow } from '../../../layers/catalogue/shared/utils/instantPause'

/** A partner's instant booking, paused (#1089, D450): every place a guest is told how a stop is booked reads the pause */
const root = join(__dirname, '../../..')
const walk = (d: string): string[] => readdirSync(d).flatMap(n => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)])
const files = ['catalogue', 'booking', 'themes', 'concierge', 'groups', 'trails', 'organisers'].flatMap(l => walk(join(root, 'layers', l, 'server')))
  .filter(f => f.endsWith('.ts')).map(f => ({ file: relative(root, f).replaceAll('\\', '/'), text: readFileSync(f, 'utf8') }))

/** Staff's and partners' own pages show what is set, so it can be changed; ordering to a flat is the guest's own stay, paid as it is ordered */
const AS_SET = [
  'layers/catalogue/server/utils/instantPause.ts',
  'layers/catalogue/server/api/host/[slug]/products/index.get.ts',
  'layers/catalogue/server/utils/partnerSchedule.ts',
  'layers/themes/server/api/admin/theme-products.get.ts',
  'layers/booking/server/utils/inStayOrders.ts',
  'layers/booking/server/utils/inStayHost.ts'
]
/** A product's own way of booking read in SQL: `p.booking_mode`. A booking's line keeps the one it was made with (`l.booking_mode`) */
const readsInSql = (all: typeof files) => all.filter(f => f.file !== AS_SET[0] && /\b(?:p|prod|product)"?\."?booking_mode\b/.test(f.text)).map(f => f.file)
const readsRaw = (all: typeof files) => all.filter(f => !AS_SET.includes(f.file) && /\bproduct\.bookingMode\b/.test(f.text)).map(f => f.file)

describe('a paused partner is on request everywhere a guest looks', () => {
  it('no guest page, quote or API reads a product\'s own way of booking by itself', () => {
    expect(files.length).toBeGreaterThan(100)
    expect(readsRaw(files)).toEqual([])
    expect(readsRaw([{ file: 'layers/catalogue/server/utils/other.ts', text: 'select({ bookingMode: product.bookingMode })' }])).toHaveLength(1)
    expect(readsInSql(files)).toEqual([])
    expect(readsInSql([{ file: 'x.ts', text: 'select p.booking_mode from product p' }])).toHaveLength(1)
    // Each named above is still there and still reads it
    for (const f of AS_SET) expect(files.find(x => x.file === f)?.text, f).toMatch(/product\.bookingMode/)
  })
  it('an occasion\'s own way of booking goes through modeNow()', () => {
    const raw = files.filter(f => /(?:item\??|fromBundle\.get\(slug\)\?)\.booking\b/.test(f.text.replace(/modeNow\((?:item\??|fromBundle\.get\(slug\)\?)\.booking\b/g, ''))).map(f => f.file)
    expect(raw).toEqual([])
  })
  it('only an instant stop changes: a quote stays a quote, and no way of its own stays none', () => {
    expect([modeNow('instant', true), modeNow('instant', false), modeNow('quote', true), modeNow('on_request', true), modeNow(undefined, true)]).toEqual(['on_request', 'instant', 'quote', 'on_request', undefined])
  })
  it('only pauseInstant() and resumeInstant() set it', () => {
    expect(files.filter(f => /instantPausedAt:|instant_paused_at\s*=/.test(f.text)).map(f => f.file)).toEqual(['layers/catalogue/server/utils/instantPause.ts'])
  })
})
