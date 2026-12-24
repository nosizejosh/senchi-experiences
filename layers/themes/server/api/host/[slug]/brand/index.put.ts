import { z } from '../../../../../../shared/app/utils/zod'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { corporateFail } from '../../../../../../booking/server/utils/corporateRoute'
import { saveBrand } from '../../../../utils/hostBrand'

const body = z.object({
  logoUrl: z.string().max(700).nullish(),
  accent: z.string().max(7),
  accentInk: z.string().max(7),
  headingFont: z.string().max(40),
  radius: z.string().max(10),
  billingName: z.string().max(200).nullish(),
  billingAddress: z.string().max(400).nullish(),
  billingTin: z.string().max(40).nullish(),
  billingEmail: z.string().max(300).nullish()
})

/** PUT /api/host/:slug/brand — owners and admins save the brand; while the add-on is on it shows at once, so the same rules apply (D284) */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the colours, the heading font and the corners.' })
  try {
    return await saveBrand(access.org.id, parsed.data, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
