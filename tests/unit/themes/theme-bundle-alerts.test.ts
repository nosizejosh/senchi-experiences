import { describe, expect, it } from 'vitest'
import { bundleAlertMessage, dueGaps, planGaps, type BundleGap, type OpenGap } from '../../../layers/themes/shared/utils/themeBundleAlerts'
// The default as built (D265); System → Reminders can change it (#660)
const THEME_BUNDLE_AGAIN_DAYS = 3

const gap = (theme: string, product: string): BundleGap => ({ theme, product, label: `${product} label`, reason: 'not published in Catalogue yet' })
const open = (id: string, theme: string, product: string, o: Partial<OpenGap> = {}): OpenGap => ({ id, themeSlug: theme, productSlug: product, label: `${product} label`, reason: 'not published in Catalogue yet', notifiedAt: null, notifiedVia: null, remindedAt: null, ...o })
const day = 86_400_000

describe('theme bundle gaps (#485, D265)', () => {
  it('a gap found for the first time is stored; one already open is not stored again', () => {
    const plan = planGaps([gap('honeymoon', 'boat'), gap('honeymoon', 'lunch'), gap('honeymoon', 'boat')], [open('1', 'honeymoon', 'lunch')])
    expect(plan.raise.map(g => g.product)).toEqual(['boat'])
    expect(plan.clear).toEqual([])
  })

  it('an open gap whose product is back, out of the bundle, or whose theme is no longer bookable is closed', () => {
    const plan = planGaps([gap('honeymoon', 'lunch')], [open('1', 'honeymoon', 'lunch'), open('2', 'honeymoon', 'boat'), open('3', 'graduation', 'cake')])
    expect(plan.clear.sort()).toEqual(['2', '3'])
    expect(plan.raise).toEqual([])
  })

  it('the same product missing from two themes is two gaps', () => {
    expect(planGaps([gap('a', 'boat'), gap('b', 'boat')], []).raise).toHaveLength(2)
  })

  it('is told when never told, and once more only after the days, never a third time', () => {
    const t0 = new Date('2027-01-10T08:00:00Z')
    const rows = [
      open('new', 't', 'a'),
      open('fresh', 't', 'b', { notifiedVia: 'email', notifiedAt: new Date(t0.getTime() - (THEME_BUNDLE_AGAIN_DAYS * day - 60_000)) }),
      open('due', 't', 'c', { notifiedVia: 'email', notifiedAt: new Date(t0.getTime() - THEME_BUNDLE_AGAIN_DAYS * day) }),
      open('done', 't', 'd', { notifiedVia: 'email', notifiedAt: new Date(t0.getTime() - 30 * day), remindedAt: new Date(t0.getTime() - 27 * day) })
    ]
    const due = dueGaps(rows, t0)
    expect(due.first.map(g => g.id)).toEqual(['new'])
    expect(due.again.map(g => g.id)).toEqual(['due'])
  })

  it('a gap marked none (never emailed) gets no reminder, even once email is set up', () => {
    const t0 = new Date('2027-01-10T08:00:00Z')
    const due = dueGaps([open('none', 't', 'a', { notifiedVia: 'none', notifiedAt: new Date(t0.getTime() - 10 * day) })], t0)
    expect(due.first).toEqual([])
    expect(due.again).toEqual([])
  })

  it('names the occasion by its name when given', () => {
    const m = bundleAlertMessage([open('1', 'lake-day-out', 'boat')], [], 'https://app.example', undefined, { 'lake-day-out': 'Lake day-out' })
    expect(m.subject).toBe('Senchi: Lake day-out is bookable but boat label is not on sale')
    expect(m.text).toContain('- Lake day-out: boat label (boat)')
  })

  it('the email names occasions, products and why, links to System → Themes and carries nothing else', () => {
    const one = bundleAlertMessage([open('1', 'honeymoon', 'boat')], [], 'https://app.example')
    expect(one.subject).toBe('Senchi: honeymoon is bookable but boat label is not on sale')
    expect(one.text).toContain('- honeymoon: boat label (boat), not published in Catalogue yet')
    expect(one.text).toContain('https://app.example/admin/82brands/system/themes')
    expect(one.text).not.toContain('only reminder')
    const both = bundleAlertMessage([open('1', 'a', 'x')], [open('2', 'b', 'y')], 'https://app.example')
    expect(both.subject).toBe('Senchi: 2 bundle items of bookable occasions are not on sale')
    expect(both.text).toContain(`Still not on sale ${THEME_BUNDLE_AGAIN_DAYS} days after the last email`)
    expect(both.text.indexOf('- a: x')).toBeLessThan(both.text.indexOf('- b: y'))
  })
})

describe('System → Reminders sets the days before the one reminder (#660, D271)', () => {
  const g = (notifiedAt: Date): OpenGap => ({ id: 'x', themeSlug: 't', productSlug: 'p', label: 'P', reason: 'draft', notifiedAt, notifiedVia: 'email', remindedAt: null })
  it('a day later with one day set; not after a day with the default', () => {
    const now = new Date('2027-01-10T12:00:00Z')
    const dayAgo = new Date('2027-01-09T12:00:00Z')
    expect(dueGaps([g(dayAgo)], now, 1).again).toHaveLength(1)
    expect(dueGaps([g(dayAgo)], now).again).toHaveLength(0)
    expect(bundleAlertMessage([], [g(dayAgo)], 'https://x', '82brands', {}, 1).text).toContain('Still not on sale 1 day after the last email')
  })
})
