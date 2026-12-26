/**
 * People around from a guest's phone (#935): the page as the server gives it,
 * and a look for changes every 20 seconds while on screen. Nothing is kept on
 * the phone.
 */
import type { AroundAct, AroundView } from '../../server/utils/aroundData'

const LOOK_MS = 20_000

export async function useAround(code: string, token: string) {
  const asked = useFetch<AroundView>(`/api/bookings/${code}/around`, { query: { token }, key: `around-${code}` })
  const { data: view, error } = asked
  const busy = ref(false)
  /** Goes up with each act, so a look asked before one can't undo it on screen */
  let acts = 0

  /** Does one thing; false when it was refused, with the words shown */
  async function act(a: AroundAct): Promise<boolean> {
    if (busy.value) return false
    busy.value = true
    acts++
    try {
      view.value = await $fetch<AroundView>(`/api/bookings/${code}/around`, { method: 'POST', body: { token, act: a } })
      return true
    }
    catch (e) {
      useGuestToast().add((e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t reach me. Check your signal and try again.')
      return false
    }
    finally {
      busy.value = false
      void look()
    }
  }
  async function look() {
    const before = acts
    const v = await $fetch<AroundView>(`/api/bookings/${code}/around`, { query: { token } }).catch(() => null)
    if (v && before === acts && !busy.value) view.value = v
  }

  let poll: ReturnType<typeof setInterval> | undefined
  const onVisible = () => { if (document.visibilityState === 'visible' && (view.value?.on || view.value?.mine)) void look() }
  onMounted(() => {
    poll = setInterval(onVisible, LOOK_MS)
    document.addEventListener('visibilitychange', onVisible)
  })
  onBeforeUnmount(() => {
    clearInterval(poll)
    document.removeEventListener('visibilitychange', onVisible)
  })
  // Last: a hook set after an await in here is never run, and the page would never look again
  await asked
  return { view, error, busy, act }
}

const dayOf = (d: string) => new Date(`${d}T00:00:00Z`)
export const aroundDay = (d: string) => formatDate(dayOf(d), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDay = (d: string) => formatDate(dayOf(d), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const aroundDays = (from: string, until: string) => from === until ? shortDay(from) : `${shortDay(from)} to ${shortDay(until)}`
