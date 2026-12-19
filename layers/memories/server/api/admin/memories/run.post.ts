import { requireFileAdmin } from '../../../../../files/server/utils/orgFiles'
import { runMemoryAnniversary, runMemoryRetention } from '../../../utils/memoryRetention'

/**
 * POST /api/admin/memories/run — run one of the album's nightly jobs now
 * (#133, D210, D211), as the night would: { job: 'retention' | 'anniversary',
 * confirm: true }. For testing on staging (memories test plan D1, D4, D5) and
 * for a night the jobs missed. A sys-admin with two-step sign-in (it can
 * destroy photos for good); nothing is shown of any album, only counts.
 */
export default defineEventHandler(async (event) => {
  await requireFileAdmin(event, { twoStep: true })
  const body = (await readBody(event).catch(() => null)) as { job?: string, confirm?: unknown } | null
  if (body?.confirm !== true) throw createError({ statusCode: 400, statusMessage: 'Send confirm: true' })
  if (body.job === 'retention') return { job: 'retention', ...(await runMemoryRetention()) }
  if (body.job === 'anniversary') return { job: 'anniversary', ...(await runMemoryAnniversary()) }
  throw createError({ statusCode: 400, statusMessage: 'Which job? retention or anniversary' })
})
