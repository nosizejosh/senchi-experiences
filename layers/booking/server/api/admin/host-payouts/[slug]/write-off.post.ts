import { eq } from 'drizzle-orm'
import { z } from '../../../../../../shared/app/utils/zod'
import { organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { ChargeError, writeOffMonth } from '../../../../utils/hostCharges'

const body = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  /** What the page showed as left of it */
  expectPesewas: z.number().int().positive(),
  reason: z.string().trim().min(3).max(300),
  confirm: z.literal(true)
})

/**
 * POST /api/admin/host-payouts/:slug/write-off — writes off what is left of a
 * month's subscription charged to a host by mistake (#806, D371). A one-way
 * door: only a sys-admin with two-step sign-in, a reason and `confirm`; never
 * what a payout that was sent has taken. No money moves here. Audited.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const [org] = await getAdminDB().select({ id: organization.id, slug: organization.slug, isHost: organization.isHost }).from(organization).where(eq(organization.slug, String(getRouterParam(event, 'slug') ?? ''))).limit(1)
  if (!org?.isHost) throw createError({ statusCode: 404, statusMessage: 'Host not found' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give the month, what is left of it, a reason of 3 to 300 characters, and tick that it was charged by mistake.' })
  try {
    return await writeOffMonth({ id: org.id, slug: org.slug! }, b.data.month, { expectPesewas: b.data.expectPesewas, reason: b.data.reason, by: user.id })
  }
  catch (err) {
    if (err instanceof ChargeError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
