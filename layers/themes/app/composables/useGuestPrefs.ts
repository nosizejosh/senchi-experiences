/**
 * Data and motion (#113, D95): the guest's own choices for this phone, kept
 * in a cookie so the server draws the page the right way first time (no
 * photos fetched and then hidden). A choice left unset follows the phone:
 * its Data Saver (the `Save-Data: on` request header, or
 * navigator.connection.saveData after loading) and its Less motion setting
 * (the CSS media query, which wins whatever the guest picks here).
 *
 * - light: drawings instead of photos, no clips, no galleries
 * - less: everything lands at once (`data-less-motion` on <html>)
 * - buzz: a tiny vibration on picks, keeps and bookings (Android only)
 *
 * docs/code/37-motion-and-media.md
 */
export interface GuestPrefs { light?: boolean, less?: boolean, buzz?: boolean }

export const PREFS_COOKIE = 'senchi_prefs'

export function useGuestPrefs() {
  const cookie = useCookie<GuestPrefs>(PREFS_COOKIE, {
    default: () => ({}),
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    path: '/'
  })
  // The phone's Data Saver: from the request on the server, from the browser after loading
  const phoneSavesData = useState('phone-saves-data', () => import.meta.server ? useRequestHeader('save-data')?.toLowerCase() === 'on' : false)
  const saved = computed<GuestPrefs>(() => (cookie.value && typeof cookie.value === 'object') ? cookie.value : {})

  const light = computed(() => saved.value.light ?? phoneSavesData.value)
  const less = computed(() => saved.value.less === true)
  const buzz = computed(() => saved.value.buzz !== false)

  function set(key: keyof GuestPrefs, value: boolean) {
    cookie.value = { ...saved.value, [key]: value }
  }

  /** After loading: the browser may know the phone saves data when the request didn't say */
  function readPhone() {
    if (import.meta.server) return
    const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    if (c?.saveData) phoneSavesData.value = true
  }

  return { light, less, buzz, set, phoneSavesData: readonly(phoneSavesData), readPhone }
}

/** True when nothing should move: the phone asks for less motion, or the guest chose it */
export function lessMotionNow(): boolean {
  if (import.meta.server) return false
  if (document.documentElement.hasAttribute('data-less-motion')) return true
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches
  }
  catch {
    return false
  }
}

/**
 * A tiny buzz for a moment (#113): only where the phone lets websites
 * vibrate (Android; iPhones don't), only if the guest hasn't turned it off,
 * never on quiet pages (Still), and in the occasion's mood.
 */
export function useBuzz() {
  const prefs = useGuestPrefs()
  return (kind: BuzzKind) => {
    if (import.meta.server || !prefs.buzz.value) return
    if (typeof navigator.vibrate !== 'function') return
    const mood = document.documentElement.dataset.motion
    const pattern = buzzPattern(isMotionMood(mood) ? mood : DEFAULT_MOTION, kind)
    if (!pattern) return
    try {
      navigator.vibrate(pattern)
    }
    catch {
      // a browser that refuses is fine: the buzz is a nicety
    }
  }
}
