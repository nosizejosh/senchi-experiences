/**
 * Motion moods (#113, D95): how an occasion's pages move. Each theme names
 * one in its tokens (`tokens.motion`); quiet occasions are always Still.
 * The mood becomes CSS variables on <html> (`--m-*`) and `data-motion`, so
 * the same utilities (`m-arrive`, `m-press`) and page transitions move
 * differently per occasion. Everything is CSS; nothing here adds code to a
 * page beyond these few values.
 *
 * Shared by the app and the server; tests in tests/unit/themes/motion.test.ts.
 */
import { isQuiet } from './occasions'

export const MOTION_MOODS = ['lively', 'easy', 'crisp', 'still'] as const
export type MotionMood = typeof MOTION_MOODS[number]

export interface MotionSpec {
  /** How long things take to arrive and pages to change */
  durMs: number
  ease: string
  /** How far things rise as they arrive */
  risePx: number
  /** The tilt a postcard arrives from */
  tiltDeg: number
  /** The gap between items arriving one after another */
  staggerMs: number
  /** How small a pressed tile or button gets */
  press: number
  /** A tap's buzz on phones that allow it; 0 for none */
  buzzMs: number
  /** What plays once when a booking is confirmed */
  booked: 'confetti' | 'ripple' | 'stamp' | 'words'
}

export const MOTION: Record<MotionMood, MotionSpec> = {
  lively: { durMs: 420, ease: 'cubic-bezier(.34,1.56,.64,1)', risePx: 24, tiltDeg: 4, staggerMs: 90, press: 0.93, buzzMs: 12, booked: 'confetti' },
  easy: { durMs: 600, ease: 'cubic-bezier(.22,1,.36,1)', risePx: 16, tiltDeg: 1.5, staggerMs: 120, press: 0.97, buzzMs: 8, booked: 'ripple' },
  crisp: { durMs: 240, ease: 'cubic-bezier(.2,0,0,1)', risePx: 8, tiltDeg: 0, staggerMs: 50, press: 0.97, buzzMs: 10, booked: 'stamp' },
  still: { durMs: 200, ease: 'linear', risePx: 0, tiltDeg: 0, staggerMs: 0, press: 1, buzzMs: 0, booked: 'words' }
}

/** Pages without an occasion (home, saved, terms) move the Easy way */
export const DEFAULT_MOTION: MotionMood = 'easy'

export const isMotionMood = (v: unknown): v is MotionMood => typeof v === 'string' && (MOTION_MOODS as readonly string[]).includes(v)

/** An occasion's mood: Still on quiet occasions whatever its tokens say, otherwise its own, else Easy */
export function motionOf(slug: string | null | undefined, tokens?: { motion?: unknown } | null): MotionMood {
  if (slug && isQuiet(slug)) return 'still'
  const m = tokens?.motion
  return isMotionMood(m) ? m : DEFAULT_MOTION
}

/** The mood as CSS variables, for the style on <html> */
export function motionVars(mood: MotionMood): Record<string, string> {
  const m = MOTION[mood]
  return {
    '--m-dur': `${m.durMs}ms`,
    '--m-ease': m.ease,
    '--m-rise': `${m.risePx}px`,
    '--m-tilt': `${m.tiltDeg}deg`,
    '--m-stagger': `${m.staggerMs}ms`,
    '--m-press': String(m.press)
  }
}

export const motionStyle = (mood: MotionMood) => Object.entries(motionVars(mood)).map(([k, v]) => `${k}: ${v}`).join('; ')

export type BuzzKind = 'pick' | 'keep' | 'booked'

/** The vibration pattern for a moment, or null for none (Still, or a mood without a buzz) */
export function buzzPattern(mood: MotionMood, kind: BuzzKind): number[] | null {
  const ms = MOTION[mood].buzzMs
  if (!ms) return null
  return kind === 'booked' ? [ms, 60, ms] : [ms]
}

/**
 * The lake day-out's own signature moment (#360, D299): its hero answers a
 * tap with rings on the water, where the finger was. Every other occasion's
 * plays when it's booked (signature.ts).
 */
export const rippleOnTap = (slug: string) => slug === 'lake-day-out'
