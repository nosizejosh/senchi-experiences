/**
 * Searching the whole manual (#666): questions find the section whose
 * text answers them, with the matching sentence; a reader's search never
 * reaches a page or a section that isn't for them (D92).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderManualPage, type Audience } from '../../../layers/manual/server/lib/manualDoc'
import { queryTerms, readableBlocks, searchBlocks, stem } from '../../../layers/manual/server/lib/manualSearch'

const root = join(__dirname, '../../..')
const files = readdirSync(join(root, 'docs/manual')).filter(f => f.endsWith('.md')).sort()
const pages = files.map(f => renderManualPage(f, readFileSync(join(root, 'docs/manual', f), 'utf8'), files)).sort((a, b) => a.order - b.order)
const search = (who: Audience[], q: string, prefix = false) => searchBlocks(readableBlocks(pages, new Set(who)), q, { prefix })

describe('the words a question is searched by', () => {
  it('drops "how do I" and keeps the meaning, stemmed', () => {
    expect(queryTerms('How do I refund a guest?')).toEqual(['refund', 'guest'])
    expect(queryTerms('how do I')).toEqual(['how', 'do', 'i'])
  })
  it.each([
    ['refund', 'refunds', 'refunded', 'refunding'],
    ['cancel', 'cancels', 'cancelled', 'cancelling'],
    ['booking', 'bookings', 'booked', 'book'],
    ['setting', 'settings', 'set'],
    ['archive', 'archived', 'archives'],
    ['change', 'changed', 'changing', 'changes'],
    ['record', 'recording', 'recordings', 'recorded'],
    ['bill', 'billing'],
    ['use', 'used', 'uses'],
    ['policy', 'policies']
  ])('every form of %s is one word', (...forms) => {
    expect(new Set(forms.map(stem)).size).toBe(1)
  })
  it('plurals and words that only look alike', () => {
    expect(stem('cancel')).not.toBe(stem('call'))
    expect(stem('status')).toBe('status')
    expect(stem('taxes')).toBe('tax')
    expect(stem('payouts')).toBe('payout')
  })
})

describe('searching the whole text (#666)', () => {
  it('every page has its intro and sections as blocks with text', () => {
    for (const p of pages) {
      expect(p.blocks.length, p.slug).toBeGreaterThan(0)
      for (const b of p.blocks) expect(b.heading, `${p.slug}#${b.anchor}`).toBeTruthy()
    }
  })

  it('a host asking how to refund a guest finds Bookings › Cancelling first, with its sentence', () => {
    const [top] = search(['host'], 'how do I refund a guest')
    expect(top).toMatchObject({ slug: 'bookings', anchor: 'cancelling', heading: 'Cancelling', matched: 2, terms: 2 })
    expect(top!.sentence).toMatch(/refunded/)
  })

  it('finds words that are only in the body, not in any heading or first line', () => {
    // "two-step sign-in" is in Cancelling's last lines, not its heading or first line
    const r = search(['host'], 'cancelling two-step sign-in undone')
    expect(r[0]).toMatchObject({ slug: 'bookings', anchor: 'cancelling' })
    expect(r[0]!.sentence).toMatch(/undone|two-step/)
  })

  it('a tester asking about a screenshot finds Screenshots and recordings near the top', () => {
    const r = search(['tester'], 'how do I add a screenshot to my report')
    expect(r.slice(0, 2).map(x => x.anchor)).toContain('screenshots-and-recordings')
  })

  it('the last word may be half typed', () => {
    expect(search(['sys-admin'], 'refu', true).some(r => r.slug === 'payments-console')).toBe(true)
    expect(search(['sys-admin'], 'refu', false)).toEqual([])
  })
  it('archive finds archived', () => {
    expect(search(['host'], 'archive').some(r => r.slug === 'catalogue' && /archived/.test(r.sentence))).toBe(true)
  })

  it('nothing for words nowhere in the manual, or an empty box', () => {
    expect(search(['host'], 'zzqx flibbert')).toEqual([])
    expect(search(['host'], '   ')).toEqual([])
  })

  it('a word only in the page title doesn\'t make a section a match, and every result has a sentence', () => {
    for (const [who, q] of [['partner', 'adding a host or partner'], ['host', 'how do I refund a guest'], ['tester', 'report']] as const) {
      for (const r of search([who], q)) expect(r.sentence, `${who}: ${q} → ${r.slug}#${r.anchor}`).not.toBe('')
    }
  })

  it('half-typed words find what they are heading for', () => {
    for (const q of ['refunde', 'cancell', 'bookin']) expect(search(['host'], q, true).length, q).toBeGreaterThan(0)
    expect(search(['host'], 'cancell', true)[0]).toMatchObject({ slug: 'bookings', anchor: 'cancelling' })
  })
})

describe('a reader searches only what they may read (D92)', () => {
  it('a tester, host or partner never gets a staff page, whatever they type', () => {
    for (const who of ['tester', 'host', 'partner'] as Audience[]) {
      for (const q of ['refund', 'payments console', 'platform switches', 'audit log', 'NUXT', 'Paystack test key']) {
        const slugs = search([who], q).map(r => r.slug)
        for (const staff of ['payments-console', 'platform-switches', 'security', 'audit-log', 'test-lab']) expect(slugs, `${who}: ${q}`).not.toContain(staff)
      }
    }
  })

  it('a section marked for sys-admins inside a page others read is never searched for them, nor its words', () => {
    const page = pages.find(p => p.blocks.some(b => b.audience?.length === 1 && b.audience[0] === 'sys-admin') && p.audience.includes('partner'))!
    expect(page).toBeDefined()
    const staff = page.blocks.find(b => b.audience?.length === 1 && b.audience[0] === 'sys-admin')!
    const blocks = readableBlocks(pages, new Set(['partner']))
    expect(blocks.some(b => b.slug === page.slug && b.anchor === staff.anchor)).toBe(false)
    // Searching for the staff section's own heading finds nothing from it
    expect(search(['partner'], staff.heading).some(r => r.slug === page.slug && r.anchor === staff.anchor)).toBe(false)
    expect(search(['sys-admin'], staff.heading).some(r => r.slug === page.slug && r.anchor === staff.anchor)).toBe(true)
  })

  it('a fixture page: tagged sections stay out of other readers\' search', () => {
    const p = renderManualPage('90-x.md', '---\ntitle: X\naudience: [host]\n---\n\nIntro words.\n\n## Open part\n\nHosts read about zebras.\n\n## Staff part <!-- for: sys-admin -->\n\nOnly staff read about quokkas.\n\n### Still staff\n\nMore quokkas.\n\n## Back to everyone\n\nHosts again, okapis.\n', ['90-x.md'])
    expect(p.blocks.map(b => [b.anchor, b.audience])).toEqual([[null, null], ['open-part', null], ['staff-part', ['sys-admin']], ['still-staff', ['sys-admin']], ['back-to-everyone', null]])
    const host = (q: string) => searchBlocks(readableBlocks([p], new Set(['host'])), q)
    expect(host('quokkas')).toEqual([])
    expect(host('zebras')[0]).toMatchObject({ anchor: 'open-part', sentence: 'Hosts read about zebras.' })
    expect(host('okapis')[0]!.anchor).toBe('back-to-everyone')
    expect(searchBlocks(readableBlocks([p], new Set(['tester'])), 'zebras')).toEqual([])
  })
})
