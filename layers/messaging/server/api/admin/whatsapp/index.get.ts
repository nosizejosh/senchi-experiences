import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { templateStatuses, whatsappSettings } from '~~/server/utils/whatsapp'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { conciergeOnWhatsApp } from '../../../utils/whatsappChats'
import { TEMPLATE_NAMES, templateDefinition, templatePreview } from '../../../../shared/utils/templates'

/** GET /api/admin/whatsapp — sys-admins only (#43, D280): on or off and what is missing (names, never values), each template with Meta's word on it, and the last 30 days by outcome */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const s = whatsappSettings()
  const [approval, counts] = await Promise.all([
    templateStatuses(),
    getAdminDB().execute(sql`select status, count(*)::int as n from message_log where channel = 'whatsapp' and created_at > now() - interval '30 days' group by status`)
  ])
  const [covered] = (await getAdminDB().execute(sql`select count(*)::int as n from message_log where channel = 'whatsapp' and cover is not null and created_at > now() - interval '30 days'`)).rows as Array<{ n: number }>
  return {
    on: s.on,
    enabled: s.enabled,
    missing: s.missing,
    standIn: s.standIn,
    live: process.env.NUXT_MESSAGES_LIVE === 'true',
    concierge: conciergeOnWhatsApp(),
    canSubmit: !!s.token && !!s.accountId,
    /** null when Meta can't be asked */
    asked: approval !== null,
    templates: TEMPLATE_NAMES.map(name => ({ name, to: templateDefinition(name).to, when: templateDefinition(name).when, preview: templatePreview(name), status: approval ? approval[name] ?? 'NOT_SENT' : null })),
    counts: Object.fromEntries((counts.rows as Array<{ status: string, n: number }>).map(r => [r.status, r.n])),
    covered: covered?.n ?? 0
  }
})
