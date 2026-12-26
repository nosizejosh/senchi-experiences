import { earliestBookable, latestBookable } from '../../shared/utils/bookingRules'

/**
 * Today and the first and last day people can book, on a page that may stay
 * open for days (#863): a tab left past midnight, or past the hour same-day
 * bookings close (System → Bookings, D374), would otherwise go on offering a
 * day that has gone. Both fall on the hour in Ghana, which is UTC, so it looks
 * again then and whenever the page is seen again: a phone asleep runs no timers.
 */
export function useBookableDays() {
  const words = useBookingWords()
  const now = ref(Date.now())
  const at = computed(() => new Date(now.value))
  const today = computed(() => at.value.toISOString().slice(0, 10))
  const earliest = computed(() => earliestBookable(words.value, at.value))
  const latest = computed(() => latestBookable(words.value, at.value))
  let timer: ReturnType<typeof setTimeout> | undefined
  function look() {
    now.value = Date.now()
    clearTimeout(timer)
    const HOUR = 3_600_000
    timer = setTimeout(look, HOUR - Date.now() % HOUR + 250)
  }
  const seen = () => { if (document.visibilityState === 'visible') look() }
  onMounted(() => {
    look()
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('pageshow', seen)
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', seen)
    window.removeEventListener('pageshow', seen)
  })
  return { today, earliest, latest }
}
