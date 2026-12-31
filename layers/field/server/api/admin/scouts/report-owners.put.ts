import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { z } from '../../../../../shared/app/utils/zod'
import { saveReportOwners } from '../../../utils/fieldReportOwnersNow'

/** PUT /api/admin/scouts/report-owners — who has which kind (#1108): two-step sign-in, a reason and the version read, kept in its history */
const who = z.string().min(1).max(60)
const body = z.object({ owners: z.object({ guest: who, partner: who, site: who }), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'One of those can\'t be read. Reload the page and try again.' })
  return await saveReportOwners(b.data.owners, { userId: me.id, reason: b.data.reason, basedOn: b.data.basedOn })
})
