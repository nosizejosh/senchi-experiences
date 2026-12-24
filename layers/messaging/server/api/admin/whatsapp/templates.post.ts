import { logAuditEvent } from '~~/server/utils/auditLogger'
import { submitTemplate, templateStatuses } from '~~/server/utils/whatsapp'
import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { receiptSettings } from '../../../../../booking/shared/utils/receipt'
import { TEMPLATE_NAMES, templateForMeta } from '../../../../shared/utils/templates'

const body = z.object({ confirm: z.literal(true) })

/**
 * POST /api/admin/whatsapp/templates — sends Meta the templates it hasn't
 * got, for approval (#43, D299): a sys-admin with two-step sign-in and
 * `confirm`. Nothing reaches a guest. The buttons open this environment's
 * address, so send them from where they will be used.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  if (!body.safeParse(await readBody(event).catch(() => null)).success) throw createError({ statusCode: 400, statusMessage: 'Send confirm: true.' })
  const have = await templateStatuses()
  if (!have) throw createError({ statusCode: 503, statusMessage: 'Meta can\'t be asked: check NUXT_WHATSAPP_ACCESS_TOKEN and NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID.' })
  const site = receiptSettings().base
  if (!/^https:\/\//.test(site) && !/^http:\/\/localhost/.test(site)) throw createError({ statusCode: 503, statusMessage: 'NUXT_APP_URL must be this site\'s https address.' })
  const sent: string[] = []
  const refused: Array<{ name: string, why: string }> = []
  for (const name of TEMPLATE_NAMES.filter(n => !have[n])) {
    const r = await submitTemplate(templateForMeta(name, site))
    if (r.ok) sent.push(name)
    else refused.push({ name, why: r.error ?? 'refused' })
  }
  await logAuditEvent({ userId: user.id, category: 'platform', action: 'whatsapp.templates_sent', targetType: 'whatsapp', targetId: 'templates', status: refused.length ? 'failure' : 'success', details: JSON.stringify({ sent, refused: refused.map(r => r.name) }) })
  return { sent, refused }
})
