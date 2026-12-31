import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { LEAD_PAGE_KINDS, type LeadPageKind } from '../../../../../shared/utils/atlasDiscovery'
import { pasteLeadPage } from '../../../../utils/atlasDiscovery'

const body = z.object({ id: z.uuid().optional(), kind: z.enum(Object.keys(LEAD_PAGE_KINDS) as [LeadPageKind, ...LeadPageKind[]]), title: z.string().max(400), url: z.string().max(2000), words: z.string().max(100_000), againDays: z.number().int().min(7).max(400).nullable() }).strict()

/** POST /api/admin/atlas-leads/pages — a public page's words for the Supply desk to read tonight (#1111, D499); with an id, the same page pasted again. The server never opens its address. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say what the page is, its address, and paste its words.' })
  return await pasteLeadPage(me.id, input.data)
})
