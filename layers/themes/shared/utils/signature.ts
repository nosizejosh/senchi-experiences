/**
 * A signature moment for each occasion (#360, D299): one small thing that
 * belongs to it alone, on top of its motion mood. The lake day-out's is on
 * its page (`rippleOnTap()` in motion.ts); everyone else's plays once over
 * the pass when the booking is confirmed. Drawn shapes and CSS, nothing to
 * download; only BookedMoment.vue, itself loaded for that moment, carries
 * them. Quiet occasions keep none, and an occasion without one here has its
 * mood's moment alone.
 *
 * tests/unit/themes/signature.test.ts.
 */
import { isQuiet } from './occasions'

/** How the pieces move: the keyframes in BookedMoment.vue, each at most 2 seconds, delays included */
export type SignatureMotion = 'toss' | 'rise' | 'fly' | 'meet' | 'breathe' | 'glow' | 'swing'

export interface SignaturePiece {
  /** A path in a 24 × 24 box */
  d: string
  /** Fill: a brand fill, white, or `none` for a line in the pass's own ink */
  fill: string
  /** Pixels across */
  size: number
  /** Where it ends or turns, in pixels from the pass's middle */
  x: number
  y: number
  delayMs?: number
}
export interface Signature { name: string, motion: SignatureMotion, pieces: SignaturePiece[] }

const SUN = 'var(--ds-sun)'
const MANGO = 'var(--ds-mango)'
const LAGOON = 'var(--ds-lagoon)'
const HIBISCUS = 'var(--ds-hibiscus)'
const WHITE = '#ffffff'

const CAP = 'M12 4 1 9l11 5 11-5zM5 12.2V16c0 1.7 3.1 3 7 3s7-1.3 7-3v-3.8l-7 3.2zM21 10v6h1.4v-6.6z'
const BALLOON = 'M12 1.5c-4.1 0-7 3-7 7 0 4.4 3.4 8.2 6.2 9l-1 1.7h1.3V23h1v-3.8h1.3l-1-1.7c2.8-.8 6.2-4.6 6.2-9 0-4-2.9-7-7-7z'
const HEART = 'M12 21S3 15.2 3 9.2C3 6.3 5.2 4 8 4c1.7 0 3.2.9 4 2.2C12.8 4.9 14.3 4 16 4c2.8 0 5 2.3 5 5.2C21 15.2 12 21 12 21z'
const PLANE = 'M22 12c0-.9-.8-1.6-1.8-1.6h-5.4L9.5 2H7.3l2.5 8.4H5.2L3.5 8.2H1.8L2.9 12l-1.1 3.8h1.7l1.7-2.2h4.6L7.3 22h2.2l5.3-8.4h5.4c1 0 1.8-.7 1.8-1.6z'
const RING = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 3.2a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.6z'
const MOON = 'M20.5 14.8A9 9 0 0 1 9.2 3.5a9 9 0 1 0 11.3 11.3z'
const STAR = 'M12 2.5l2.3 7.2 7.2 2.3-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3z'
const LEAF = 'M20.5 3.5C11 3.5 4 8 4 15c0 1.5.4 2.8 1 4l-1.5 1.5 1.4 1.4L6.5 20.3c1.1.5 2.3.7 3.5.7 7 0 10.5-8 10.5-17.5zM7 17.5c2-4 5-7 9-9-3 2.7-5.7 5.8-7.5 9.6z'
const PERSON = 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 21c0-4.4 3.2-7.5 7.5-7.5s7.5 3.1 7.5 7.5z'
const TAG = 'M9.5 2v4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-1.5V2zm1.5 1.5h2V6h-2zM9 11h6v1.6H9zm0 3.5h6v1.6H9z'

const SIGNATURES: Record<string, Signature> = {
  'graduation': { name: 'caps in the air', motion: 'toss', pieces: [
    { d: CAP, fill: WHITE, size: 46, x: 0, y: -40 },
    { d: CAP, fill: SUN, size: 34, x: -78, y: -26, delayMs: 110 },
    { d: CAP, fill: SUN, size: 34, x: 80, y: -30, delayMs: 190 }
  ] },
  'anniversary-or-birthday': { name: 'balloons let go', motion: 'rise', pieces: [
    { d: BALLOON, fill: SUN, size: 44, x: -56, y: -96 },
    { d: BALLOON, fill: WHITE, size: 52, x: 4, y: -112, delayMs: 160 },
    { d: BALLOON, fill: LAGOON, size: 40, x: 62, y: -90, delayMs: 300 }
  ] },
  'diaspora-homecoming': { name: 'a plane coming in', motion: 'fly', pieces: [
    { d: PLANE, fill: WHITE, size: 48, x: 0, y: 0 }
  ] },
  'romantic-weekend': { name: 'two hearts meeting', motion: 'meet', pieces: [
    { d: HEART, fill: HIBISCUS, size: 44, x: -15, y: -4 },
    { d: HEART, fill: WHITE, size: 44, x: 15, y: 4, delayMs: 60 }
  ] },
  'honeymoon': { name: 'two rings linking', motion: 'meet', pieces: [
    { d: RING, fill: SUN, size: 54, x: -16, y: 0 },
    { d: RING, fill: WHITE, size: 54, x: 16, y: 0, delayMs: 60 }
  ] },
  'stay-by-the-volta': { name: 'the moon and the first stars', motion: 'glow', pieces: [
    { d: MOON, fill: SUN, size: 52, x: 0, y: -6 },
    { d: STAR, fill: WHITE, size: 18, x: -58, y: -30, delayMs: 260 },
    { d: STAR, fill: WHITE, size: 14, x: 54, y: -38, delayMs: 420 },
    { d: STAR, fill: WHITE, size: 12, x: 72, y: 14, delayMs: 560 }
  ] },
  'wellness-reset': { name: 'one slow breath', motion: 'breathe', pieces: [
    { d: LEAF, fill: WHITE, size: 56, x: 0, y: 0 }
  ] },
  'team-day-out': { name: 'the team gathering', motion: 'meet', pieces: [
    { d: PERSON, fill: SUN, size: 34, x: -46, y: 8 },
    { d: PERSON, fill: MANGO, size: 34, x: 46, y: 8, delayMs: 60 }
  ] },
  'business-trip': { name: 'a case tagged and ready', motion: 'swing', pieces: [
    { d: TAG, fill: WHITE, size: 44, x: 58, y: -10 }
  ] }
}

/** The moment an occasion plays when its booking is confirmed; null for quiet ones, the lake (its is on its page) and any without one */
export const signatureOf = (slug: string | null | undefined): Signature | null => slug && !isQuiet(slug) && Object.hasOwn(SIGNATURES, slug) ? SIGNATURES[slug]! : null
