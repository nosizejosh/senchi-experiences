import { appStartsEmpty } from '../../shared/utils/appManifest'

/**
 * On a booking and the planner, for Apple's browsers (#980, D387): the
 * manifest with no start address, so the icon opens this very page. The
 * first manifest a page links wins, so it goes above the site's own.
 */
export function usePageManifest() {
  const ua = import.meta.server ? useRequestHeader('user-agent') ?? '' : navigator.userAgent
  if (appStartsEmpty(ua)) useHead({ link: [{ rel: 'manifest', href: '/page.webmanifest', tagPriority: 'critical' }] })
}
