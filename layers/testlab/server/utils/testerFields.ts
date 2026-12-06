import { z } from 'zod'

/** Device kinds match the coverage matrix (D64) */
export const DEVICE_KINDS = ['iphone', 'samsung', 'tecno-infinix', 'android-other', 'laptop'] as const
export const BROWSERS = ['safari', 'chrome', 'opera', 'samsung-internet', 'edge', 'firefox'] as const

export const devicesSchema = z.array(z.object({
  kind: z.enum(DEVICE_KINDS),
  model: z.string().trim().min(2).max(60),
  os: z.string().trim().max(40).optional(),
  browsers: z.array(z.enum(BROWSERS)).max(6).optional()
}).strict()).max(6)

/** Ghana mobile money: 10 digits starting 0, or +233 and 9 digits; stored as 0XXXXXXXXX */
export const momoShape = {
  momoName: z.string().trim().min(2).max(80).nullable(),
  momoNumber: z.string().trim().transform(s => s.replace(/[\s-]/g, '').replace(/^\+?233/, '0'))
    .pipe(z.string().regex(/^0\d{9}$/, 'MoMo number: 10 digits, like 024 123 4567')).nullable(),
  momoNetwork: z.enum(['mtn', 'telecel', 'airteltigo']).nullable()
}
