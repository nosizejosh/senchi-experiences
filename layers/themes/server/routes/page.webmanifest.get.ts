import { pageManifest } from '../../shared/utils/appManifest'

/**
 * GET /page.webmanifest — public (#980, D389): the guest app's manifest
 * without a start address, linked by the booking page and the planner for
 * Apple's browsers, so the icon opens the page it was added from. The same
 * for everyone: it says nothing about the page or the guest.
 */
export default defineEventHandler((event) => {
  setHeader(event, 'content-type', 'application/manifest+json')
  setHeader(event, 'cache-control', 'no-cache')
  return pageManifest()
})
