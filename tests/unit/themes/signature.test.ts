/**
 * A signature moment for each occasion (#360, D299): every seeded occasion
 * has exactly one, quiet ones none, and each fits the booked moment's time.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rippleOnTap } from '../../../layers/themes/shared/utils/motion'
import { isQuiet } from '../../../layers/themes/shared/utils/occasions'
import { signatureOf } from '../../../layers/themes/shared/utils/signature'

const slugs = (JSON.parse(readFileSync('seeds/themes.json', 'utf8')).themes as { slug: string }[]).map(t => t.slug)
const moment = readFileSync('layers/booking/app/components/BookedMoment.vue', 'utf8')

describe('signature moments', () => {
  it.each(slugs)('%s has one of its own, or none on a quiet page', (slug) => {
    expect(Number(!!signatureOf(slug)) + Number(rippleOnTap(slug))).toBe(isQuiet(slug) ? 0 : 1)
  })
  it('no two occasions share one', () => {
    const names = slugs.map(s => signatureOf(s)?.name).filter(Boolean)
    expect(new Set(names).size).toBe(names.length)
  })
  it('an occasion without one, or no occasion, has its mood\'s moment alone', () => {
    for (const s of ['a-new-occasion', 'constructor', '', null, undefined]) expect(signatureOf(s)).toBeNull()
  })
  it.each(slugs.filter(s => signatureOf(s)))('%s moves by keyframes that exist and ends before the moment is taken away (2.4 s)', (slug) => {
    const s = signatureOf(slug)!
    expect(moment).toContain(`@keyframes sig-${s.motion} {`)
    const ms = Number(new RegExp(`\\.sig-${s.motion} \\{[^}]*animation-duration: (\\d+)ms`).exec(moment)?.[1] ?? /\.sig \{[^}]*animation-duration: (\d+)ms/.exec(moment)![1])
    expect(ms + Math.max(...s.pieces.map(p => p.delayMs ?? 0))).toBeLessThanOrEqual(2400)
  })
})
