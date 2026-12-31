/**
 * The trip-day board's page (#1112, D474) is refused on the server to anyone
 * who isn't a sys-admin or on the duty roster (404), like System pages (D27);
 * signed-out visitors go to sign-in and come back to the call they opened.
 * Its APIs check for themselves.
 */
import { getAuthSession } from '~~/server/utils/auth'
import { mayWorkTripDays } from '../utils/dutyRoster'

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET') return
  const path = event.path.split('?')[0] || '/'
  if (!/^\/admin\/[^/]+\/trip-days(?:\/|$)/.test(path)) return
  const session = await getAuthSession(event).catch(() => null)
  if (!session?.user) return sendRedirect(event, `/signin?redirect=${encodeURIComponent(event.path)}`, 302)
  // Fail closed (D27): if the check can't run, refuse
  const may = await mayWorkTripDays(session.user).catch(() => {
    throw createError({ statusCode: 503, statusMessage: 'Could not check your access. Please try again.' })
  })
  if (!may) throw createError({ statusCode: 404, statusMessage: 'Page not found' })
})
