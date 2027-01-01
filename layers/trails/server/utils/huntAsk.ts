import { z } from '../../../shared/app/utils/zod'
import type { HuntAsk } from './huntData'

const words = (max: number) => z.string().max(max)
const ask = z.object({
  trail: z.string().uuid(),
  plan: words(400),
  ticket: z.string().uuid().nullish().transform(v => v ?? null),
  uses: z.array(words(12)).max(40),
  title: words(60),
  date: words(10),
  from: words(5),
  to: words(5),
  teams: z.number().int().min(0).max(20),
  marshals: z.array(z.object({ name: words(40), phone: words(24) }).strict()).max(12),
  crossing: z.union([z.object({ none: z.literal(true) }).strict(), z.object({ marshal: words(40) }).strict()]).nullable(),
  keepAway: words(160),
  prize: words(120),
  checks: z.array(words(20)).max(10)
}).strict()

/** The form for opening a hunt, as sent */
export function huntAsk (body: unknown): HuntAsk {
  const p = ask.safeParse(body)
  if (!p.success) throw createError({ statusCode: 400, statusMessage: 'Check the form' })
  return p.data
}
