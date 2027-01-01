import { z } from '../../../shared/app/utils/zod'
import type { TicketAsk } from '../../shared/utils/huntTicket'

const words = (max: number) => z.string().max(max)
const ask = z.object({
  product: z.string().uuid(),
  date: words(10),
  from: words(5),
  to: words(5),
  least: z.number().int().min(0).max(200),
  most: z.number().int().min(0).max(200),
  ifShort: z.enum(['move', 'refund']),
  moveTo: words(10),
  agreed: z.boolean(),
  prize: words(120).default('')
}).strict()

/** The form for putting a hunt on sale, as sent. No amount is in it: the price is its product's */
export function ticketAsk(body: unknown): TicketAsk {
  const p = ask.safeParse(body)
  if (!p.success) throw createError({ statusCode: 400, statusMessage: 'Check the form' })
  return p.data
}
