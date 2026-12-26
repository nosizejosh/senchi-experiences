import { z } from '../../../shared/app/utils/zod'
import { UUID } from '../../../catalogue/server/utils/hostCatalogue'
import { CorporateError } from './corporate'

/** A CorporateError as the route's answer (status, words, details); anything else is rethrown */
export function corporateFail(err: unknown): never {
  if (err instanceof CorporateError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
  throw err
}

/** A company's details as the routes take them; the rules are accountProblems() */
export const companyBody = z.object({
  name: z.string().max(200),
  address: z.string().max(400).nullish(),
  tin: z.string().max(40).nullish(),
  billingEmail: z.string().max(300).nullish(),
  notes: z.string().max(1200).nullish(),
  active: z.boolean().optional(),
  /** What the company pays a person on a team trip unless the trip says otherwise (#614, D253) */
  defaultAllowancePesewas: z.number().int().nullish()
})

/** A rate card as the routes take it; the rules are cardProblems() and belowFloor(). `reason` and `seenAt` (the card's `updatedAt` as read) go with a change of prices or days (#779, D380) */
export const cardBody = z.object({
  validFrom: z.string().max(10),
  validTo: z.string().max(10),
  note: z.string().max(600).nullish(),
  prices: z.array(z.object({ productId: z.string().regex(UUID), unitPricePesewas: z.number().int() })).max(100),
  reason: z.string().trim().max(300).optional(),
  seenAt: z.iso.datetime().transform(s => new Date(s).toISOString()).optional()
})
