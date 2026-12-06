/**
 * /lab (Test Lab, D64, #279) is refused on the server to anyone who isn't a
 * tester (404), like System pages (D27); signed-out visitors go to sign-in.
 * Its APIs check for themselves.
 */
import { getAuthSession } from '~~/server/utils/auth'
import { findTester } from '../utils/tester'

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET') return
  const path = event.path.split('?')[0] || '/'
  if (path !== '/lab' && !path.startsWith('/lab/')) return
  const session = await getAuthSession(event).catch(() => null)
  if (!session?.user) return sendRedirect(event, `/signin?redirect=${encodeURIComponent(path)}`, 302)
  // Fail closed (D27): if the check can't run, refuse
  const row = await findTester(session.user.id).catch(() => {
    throw createError({ statusCode: 503, statusMessage: 'Could not check your access. Please try again.' })
  })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Page not found' })
})
