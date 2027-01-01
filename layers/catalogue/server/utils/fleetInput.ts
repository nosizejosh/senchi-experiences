import type { H3Event } from 'h3'
import { z } from 'zod'
import { CAR_PAPER_KEYS, type VehicleInput, type VehiclePrice } from '../../shared/utils/fleet'

/**
 * A car as the page sends it (#1118): shapes and sizes only. What each answer
 * may be is `vehicleProblems()`, the same words the page shows.
 */
const words = z.string().max(120)
const whole = z.number().int().min(-1).max(100_000)
const pesewas = z.number().int().min(0).max(100_000_000)
/** Strict: a price by the day with a kilometre in it is refused, not trimmed (D528) */
const price = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('day'), area: words, insidePesewas: pesewas.nullable(), outsidePesewas: pesewas.nullable(), driver: z.enum(['always', 'optional', 'never']), driverPesewas: pesewas.nullable() }),
  z.strictObject({ mode: z.literal('km'), kmPesewas: pesewas, leastPesewas: pesewas, waitPesewas: pesewas.nullish() }),
  z.strictObject({ mode: z.literal('meter'), startPesewas: pesewas, kmPesewas: pesewas, waitPesewas: pesewas.nullish() })
])
export const vehicleBody = z.strictObject({
  type: words, seats: whole, make: words, model: words, year: whole, colour: words, plate: words,
  airCon: z.boolean(), bigBags: whole, childSeats: whole, price: price.nullable()
})
/** Both say the same, so a field added to one fails the build until it is in the other */
const _same = (v: z.infer<typeof vehicleBody>): VehicleInput & { price: VehiclePrice | null } => v

export const vehicleChangeBody = z.strictObject({ car: vehicleBody.optional(), offRoad: z.boolean().optional(), seenAt: z.iso.datetime(), reason: z.string().trim().max(300).optional() })
/** Rows of a sheet: as many as System allows is asked of the count, so a longer one is refused in words */
export const sheetBody = z.strictObject({
  rows: z.array(z.strictObject({ key: z.string().max(40), id: z.uuid().optional(), seenAt: z.iso.datetime().optional(), car: vehicleBody }).refine(r => !r.id === !r.seenAt)).min(1).max(2000),
  reason: z.string().trim().max(300).optional()
})
export const paperBody = z.strictObject({ kind: z.enum(CAR_PAPER_KEYS as [typeof CAR_PAPER_KEYS[number], ...typeof CAR_PAPER_KEYS]), expiresOn: z.string().max(10), fileId: z.uuid() })

/** The body, or 400 in words that say which part was wrong */
export async function readFleetBody<T extends z.ZodType>(event: H3Event, schema: T, what: string): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) {
    const at = parsed.error.issues[0]?.path.at(-1)
    throw createError({ statusCode: 400, statusMessage: `${what}${at ? ` (${String(at).slice(0, 30)})` : ''}` })
  }
  return parsed.data
}
