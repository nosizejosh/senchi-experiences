import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { importLeads, pipelineFail } from '../../../utils/leads'

/** Far past 2,000 full rows; the rows themselves are capped by the setting */
const CSV_MAX_CHARS = 2_000_000
const body = z.object({ csv: z.string().min(1).max(CSV_MAX_CHARS), confirm: z.boolean().default(false) })

/** POST /api/admin/pipeline/import — { csv, confirm? }: says what the file would add and what it skips, with why; adds them only with `confirm` (#1095, D439). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Choose a CSV file of up to 2 MB.' })
  try {
    return await importLeads(parsed.data.csv, parsed.data.confirm, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
