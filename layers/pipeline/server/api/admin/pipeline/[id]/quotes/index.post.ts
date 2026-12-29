import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../../booking/shared/utils/holds'
import { z } from '../../../../../../../shared/app/utils/zod'
import { linkQuote, pipelineFail } from '../../../../../utils/leads'

const body = z.object({ code: z.string().trim().toUpperCase().max(20), askedAt: z.iso.datetime().nullish() })

/** POST /api/admin/pipeline/:id/quotes — { code, askedAt? }: links a request or a quote to its lead, or corrects when they asked (#1095, D440). `askedAt` is only ever earlier than the booking; null is the booking's own time, and without it a linked quote keeps the time it has. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success || !isBookingCode(parsed.data.code)) throw createError({ statusCode: 400, statusMessage: 'Give the booking\'s code, like SNCH-7KQ2MD.' })
  const { code, askedAt } = parsed.data
  try {
    return await linkQuote(id, code, typeof askedAt === 'string' ? new Date(askedAt) : askedAt, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
