import { movedGuestsAddress } from '../../../../shared/utils/guestsAddress'

/**
 * /admin/<host>/customers is now /admin/<host>/guests (#421, D140): a
 * permanent redirect, before any page or sign-in check. A server route for
 * this one address, not a middleware, so nothing runs on other requests.
 * It tells a visitor nothing, and the new address is protected as before.
 */
export default defineEventHandler((event) => {
  const to = movedGuestsAddress(event.path)
  if (!to) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  return sendRedirect(event, to, 301)
})
