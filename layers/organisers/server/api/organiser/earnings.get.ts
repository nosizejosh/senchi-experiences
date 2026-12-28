import { requireAuth } from '~~/server/utils/auth'
import { organiserOf } from '../../utils/organiserData'
import { organiserEarnings } from '../../utils/organiserEarnings'

/**
 * GET /api/organiser/earnings — the signed-in organiser's own share (#992,
 * D429): the next payment, trips to come, what was paid, and a line for each
 * booking. Someone paused, or while organisers are off, still reads what they
 * earned. 401 signed out, 403 for anyone not approved. Never another
 * organiser's trips, a guest, a rate or a margin.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'private, no-store')
  const user = await requireAuth(event)
  const { mine } = await organiserOf(user.id)
  if (mine?.status !== 'approved') throw createError({ statusCode: 403, statusMessage: 'Only an approved organiser has earnings.' })
  return { name: mine.name, pausedOn: mine.pausedAt ? mine.pausedAt.toISOString().slice(0, 10) : null, ...await organiserEarnings(mine.id, !!mine.pausedAt) }
})
