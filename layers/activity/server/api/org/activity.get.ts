import { z } from 'zod'
import { requireOrgAccess } from '~~/server/utils/orgKinds'
import { csvRow } from '../../../../booking/shared/utils/payouts'
import { STATUS_LABEL, staffCedis } from '../../../../booking/shared/utils/staff'
import { ACTIVITY_WHO, activityGroups, activityKindLabel, activityLine, isActivityDay, OUTCOME_WORDS, type ActivityLine } from '../../../shared/utils/activityPage'
import { ACTIVITY_CSV_MOST, ACTIVITY_PAGE, activityFeed, activityPeople, platformName, viewOf } from '../../utils/activityFeed'
import { trace } from '../../utils/trace'

const day = z.string().refine(isActivityDay)
const query = z.object({
  slug: z.string().min(1).max(80),
  kind: z.string().max(20).optional(),
  who: z.union([z.enum(ACTIVITY_WHO), z.uuid()]).optional(),
  from: day.optional(),
  to: day.optional(),
  q: z.string().trim().max(80).optional(),
  after: z.uuid().optional(),
  format: z.enum(['json', 'csv']).default('json')
})

/**
 * GET /api/org/activity?slug=…&kind=&who=&from=&to=&q=&after=&format=json|csv
 * — Settings → Activity (#991, D403): what happened in this organisation,
 * newest first. A host reads its own events, a partner its own and those it is
 * named on. Its members read, its owners and admins download, and the download
 * is an event too. A sys-admin may read any, for support.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'private, no-store')
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give days as YYYY-MM-DD and choose from the filters' })
  const { slug, kind, after, format, ...rest } = parsed.data
  const { org, role, user } = await requireOrgAccess(event, slug)
  const as = viewOf(org)
  if (kind && !activityGroups(as).some(g => g.key === kind)) throw createError({ statusCode: 400, statusMessage: 'Choose from the filters' })
  if (rest.from && rest.to && rest.from > rest.to) throw createError({ statusCode: 400, statusMessage: 'The first day is after the last' })
  const filter = { ...rest, group: kind }
  const mayDownload = role === 'owner' || role === 'admin'
  if (format === 'json') {
    const [feed, people, platform] = await Promise.all([activityFeed(org, filter, { limit: ACTIVITY_PAGE, after }), activityPeople(org), platformName()])
    return { as, both: org.isHost && org.isPartner, platform, mayDownload, people, ...feed }
  }
  if (!mayDownload) throw createError({ statusCode: 403, statusMessage: 'Only owners and admins can download the activity' })
  const { lines, next } = await activityFeed(org, filter, { limit: ACTIVITY_CSV_MOST })
  if (next) throw createError({ statusCode: 400, statusMessage: `That is more than ${ACTIVITY_CSV_MOST.toLocaleString('en-GH')} lines. Choose fewer days and try again.` })
  await trace({ action: 'activity.exported', subject: { type: 'organization', id: org.id }, userId: user.id, facts: { items: lines.length, from: rest.from, to: rest.to } })
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="Activity ${org.slug}${rest.from ? ` from ${rest.from}` : ''}${rest.to ? ` to ${rest.to}` : ''}.csv"`)
  return csv(lines)
})

/** A byte order mark first, so Excel reads the cedi sign */
function csv(lines: ActivityLine[]): string {
  const words = { cedis: staffCedis, status: STATUS_LABEL }
  return '\uFEFF' + [
    csvRow(['Day', 'Time (Accra)', 'Kind', 'What happened', 'Outcome', 'Who', 'About', 'Details']),
    ...lines.map((e) => {
      const { what, more } = activityLine(e, words)
      return csvRow([e.at.slice(0, 10), e.at.slice(11, 16), activityKindLabel(e.kind), what, OUTCOME_WORDS[e.outcome] ?? 'Done', e.by ?? 'The site', e.about.join(', '), more])
    })
  ].join('\r\n') + '\r\n'
}
