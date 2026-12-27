import { z } from '../../../shared/app/utils/zod'
import { ACTIVITY_KINDS } from '../../shared/utils/activity'
import { isActivityDay } from '../../shared/utils/activityPage'
import { PLATFORM_WHO } from '../../shared/utils/platformActivity'
import type { PlatformFilter } from './platformFeed'

/** System → Activity's filters (#1036), the same for the page, a support tool and the file */
const day = z.string().refine(isActivityDay)
const filter = {
  q: z.string().trim().max(120).optional(),
  kind: z.enum(ACTIVITY_KINDS).optional(),
  who: z.union([z.enum(PLATFORM_WHO.map(w => w.value) as [string, ...string[]]), z.uuid()]).optional(),
  outcome: z.enum(['success', 'failure', 'pending', 'held']).optional(),
  level: z.enum(['tenant', 'platform']).optional(),
  org: z.uuid().optional(),
  from: day.optional(),
  to: day.optional()
}
const schema = z.object({ ...filter, after: z.uuid().optional() })

export function platformQuery(input: unknown): PlatformFilter & { after?: string } {
  const q = schema.safeParse(input)
  if (!q.success) throw createError({ statusCode: 400, statusMessage: 'Give days as YYYY-MM-DD and choose from the filters' })
  if (q.data.from && q.data.to && q.data.from > q.data.to) throw createError({ statusCode: 400, statusMessage: 'The first day is after the last' })
  return q.data
}
