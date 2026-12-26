import { appStartsEmpty } from '../../shared/utils/appManifest'

/** The address an iPhone's icon should open, while a page that has one is showing; set on the phone only */
const address = shallowRef<(() => string) | null>(null)
export const useIconAddress = () => address

/**
 * On a booking and the planner, for Apple's browsers (#980, D389): the
 * manifest with no start address, so the icon opens this very page. It takes
 * the place of the site's own (the same key), however the guest came here: a
 * browser reads only the first one. `opens` is the page as a link that needs
 * nothing kept on the phone; the steps put it in the address bar.
 */
export function usePageManifest(opens: () => string) {
  const ua = import.meta.server ? useRequestHeader('user-agent') ?? '' : navigator.userAgent
  if (appStartsEmpty(ua)) useHead({ link: [{ key: 'manifest', rel: 'manifest', href: '/page.webmanifest' }] })
  onMounted(() => { address.value = opens })
  onBeforeUnmount(() => { if (address.value === opens) address.value = null })
}
