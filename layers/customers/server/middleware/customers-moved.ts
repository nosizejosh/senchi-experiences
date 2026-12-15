import { movedGuestsAddress } from '../../shared/utils/guestsAddress'

/**
 * /admin/<host>/customers is now /admin/<host>/guests (#421, D140): a
 * permanent redirect, before any page or sign-in check. It tells a visitor
 * nothing, and the new address is protected as before.
 */
export default defineEventHandler((event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const to = movedGuestsAddress(event.path)
  if (to) return sendRedirect(event, to, 301)
})
