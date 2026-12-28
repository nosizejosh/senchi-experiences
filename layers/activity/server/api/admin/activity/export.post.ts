import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { csvRow } from '../../../../../booking/shared/utils/payouts'
import { STATUS_LABEL, staffCedis } from '../../../../../booking/shared/utils/staff'
import { activityKindLabel, OUTCOME_WORDS } from '../../../../shared/utils/activityPage'
import { PLATFORM_CSV_HEAD, platformDetails } from '../../../../shared/utils/platformActivity'
import { ACTIVITY_CSV_MOST } from '../../../utils/activityFeed'
import { platformFeed } from '../../../utils/platformFeed'
import { platformQuery } from '../../../utils/platformQuery'
import { trace } from '../../../utils/trace'

const body = z.object({ filter: z.record(z.string(), z.unknown()).default({}), reason: z.string().trim().min(3).max(300) })

/**
 * POST /api/admin/activity/export { filter, reason } — the lines the filters
 * give, as a file (#1036, D426; Josh, 27 December): a sys-admin with two-step
 * sign-in, who says why. The download is an event, with the reason beside it,
 * written before the file is given: no line, no file. A reason staff typed on
 * a booking can name its guest, so the file doesn't have it (D427).
 */
export default defineEventHandler(async (event) => {
  const admin = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const { after: _page, ...filter } = platformQuery(b.data.filter)
  const { lines, next } = await platformFeed(filter, { limit: ACTIVITY_CSV_MOST, file: true })
  if (next) throw createError({ statusCode: 400, statusMessage: `That is more than ${ACTIVITY_CSV_MOST.toLocaleString('en-GH')} lines. Choose fewer days and try again.` })
  const kept = await trace({ action: 'activity.exported', level: 'platform', userId: admin.id, facts: { items: lines.length, from: filter.from, to: filter.to }, words: { reason: b.data.reason } })
  if (!kept) throw createError({ statusCode: 503, statusMessage: 'The download couldn\'t be recorded, so there is none. Try again.' })
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="Activity 82Brands${filter.from ? ` from ${filter.from}` : ''}${filter.to ? ` to ${filter.to}` : ''}.csv"`)
  const words = { cedis: staffCedis, status: STATUS_LABEL }
  // A byte order mark first, so Excel reads the cedi sign
  return '\uFEFF' + [csvRow(PLATFORM_CSV_HEAD), ...lines.map((e) => {
    const { what, more } = platformDetails(e, words)
    return csvRow([e.at.slice(0, 10), e.at.slice(11, 16), e.level === 'tenant' ? 'Its host or partner' : '82Brands', e.organization?.name ?? '', e.partner ?? '', activityKindLabel(e.kind), what, OUTCOME_WORDS[e.outcome] ?? 'Done', e.by ?? 'The site',
      e.about.join(', '), [more, e.reason ? `why: ${e.reason}` : '', e.error ? `answer: ${e.error}` : ''].filter(Boolean).join(' · '), e.bookingCode ?? '', e.keys.filter(k => k.label !== 'Booking').map(k => `${k.label} ${k.value}`).join(' · ')])
  })].join('\r\n') + '\r\n'
})
