/**
 * Motion moods (#113, D95): each occasion moves in its own mood, quiet
 * occasions are always Still, and the values that reach the style on <html>
 * are the table's.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buzzPattern, DEFAULT_MOTION, MOTION, MOTION_MOODS, motionOf, motionStyle, motionVars } from '../../../layers/themes/shared/utils/motion'
import { isQuiet } from '../../../layers/themes/shared/utils/occasions'
import { safeTokens } from '../../../layers/themes/shared/utils/themeSkin'

const root = join(__dirname, '../../..')
const themes = JSON.parse(readFileSync(join(root, 'seeds/themes.json'), 'utf8')).themes as { slug: string, tokens: Record<string, string> }[]

describe('motionOf', () => {
  it('uses the theme\'s own mood', () => {
    expect(motionOf('anniversary-or-birthday', { motion: 'lively' })).toBe('lively')
    expect(motionOf('team-day-out', { motion: 'crisp' })).toBe('crisp')
  })
  it('makes quiet occasions Still whatever their tokens say', () => {
    expect(motionOf('funeral-weekend', { motion: 'lively' })).toBe('still')
  })
  it('falls back to Easy for no theme, no mood or an unknown mood', () => {
    expect(motionOf(null)).toBe(DEFAULT_MOTION)
    expect(motionOf('lake-day-out', null)).toBe('easy')
    expect(motionOf('lake-day-out', { motion: 'wobbly' })).toBe('easy')
  })
})

describe('the seeded themes', () => {
  it.each(themes.map(t => [t.slug, t.tokens] as const))('%s names a mood that safeTokens keeps', (slug, tokens) => {
    expect(MOTION_MOODS).toContain(tokens.motion)
    expect(safeTokens(tokens).motion).toBe(tokens.motion)
    if (isQuiet(slug)) expect(tokens.motion).toBe('still')
  })
  it('drops a bad mood to the default', () => {
    expect(safeTokens({ motion: 'url(x)' } as never).motion).toBe(DEFAULT_MOTION)
  })
})

describe('motionVars', () => {
  it.each(MOTION_MOODS)('%s writes only plain numbers and the ease', (mood) => {
    const v = motionVars(mood)
    expect(Object.keys(v)).toEqual(['--m-dur', '--m-ease', '--m-rise', '--m-tilt', '--m-stagger', '--m-press'])
    expect(v['--m-dur']).toBe(`${MOTION[mood].durMs}ms`)
    expect(motionStyle(mood)).not.toMatch(/[<>{}"]/)
  })
  it('keeps Still still: no rise, tilt, stagger or press', () => {
    expect(motionVars('still')).toMatchObject({ '--m-rise': '0px', '--m-tilt': '0deg', '--m-stagger': '0ms', '--m-press': '1' })
  })
})

describe('buzzPattern', () => {
  it('buzzes once for a pick and twice for a booking', () => {
    expect(buzzPattern('lively', 'pick')).toEqual([12])
    expect(buzzPattern('easy', 'booked')).toEqual([8, 60, 8])
  })
  it('never buzzes on quiet pages', () => {
    expect(buzzPattern('still', 'pick')).toBeNull()
    expect(buzzPattern('still', 'booked')).toBeNull()
  })
})
