import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { atlasFields } from '../../../utils/atlasBody'
import { addEntry } from '../../../utils/atlas'

/** POST /api/admin/atlas — adds an entry: a name and what it is, and whatever else is known. `merged` when we had it already (#1109, D453). Sys-admins */
const body = atlasFields.extend({ source: z.enum(['office', 'catalogue']).default('office') })
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  return await addEntry(me.id, input.data)
})
