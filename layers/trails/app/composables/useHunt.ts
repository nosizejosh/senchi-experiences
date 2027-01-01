/**
 * A hunt from a player's phone (#934): the plan's token this phone keeps, or
 * the one it was given with a ticket's place (#1336), the server's clock, and a look for changes every 15 seconds while on screen.
 * Nothing here knows where the phone is, and nothing is stored.
 */
import type { HuntAct, HuntView } from '../../server/utils/huntData'
import type { EntryView } from '../../server/utils/huntEntry'
import { HUNT_ADULT_VERSION, HUNT_ENTRY } from '../../shared/utils/huntSeats'
import { groupError, keepGroupToken, readGroupToken } from '../../../groups/app/composables/useGroup'

export const huntError = (e: unknown) => groupError(e, 'That didn\'t reach me. Check your signal and try again.')

export function useHunt (code: string) {
  const view = ref<HuntView | null>(null)
  const why = ref<'join' | 'none' | 'lost' | null>(null)
  /** A booking's own link, and this phone has no place on it yet: what it may take */
  const byTicket = HUNT_ENTRY.test(code)
  const entry = ref<EntryView | null>(null)
  /** With storage off a place lasts while the page is open */
  let held: string | null = null
  const token = () => readGroupToken(code) ?? held
  /** The server's time: this phone's, put right by what each answer says */
  const now = ref(Date.now())
  let ahead = 0
  const headers = (): Record<string, string> => ({ [GROUP_MEMBER_HEADER]: token() ?? '' })
  const clock = (iso: string) => {
    ahead = Date.parse(iso) - Date.now()
    now.value = Date.now() + ahead
  }

  let looking = false
  async function look (full = false) {
    if (looking) return
    if (!byTicket && !token()) {
      why.value = 'join'
      return
    }
    looking = true
    try {
      const v = view.value
      const r = await $fetch<HuntView | EntryView | { same: true, now: string }>(`/api/hunts/${code}`, { headers: headers(), query: full || !v ? {} : { since: v.version, state: v.state } })
      if ('entry' in r) {
        entry.value = r
        view.value = null
        why.value = null
        looking = false
        return
      }
      entry.value = null
      clock(r.now)
      // One asked before a find and answered after it is older than what's on screen
      if (!('same' in r) && (!view.value || r.version >= view.value.version)) view.value = r
      why.value = null
    }
    catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 401 && !byTicket) {
        why.value = 'join'
        view.value = null
      }
      else if (status === 404) {
        why.value = 'none'
        view.value = null
      }
      // No signal: the page keeps what it last had
      else if (!view.value) why.value = 'lost'
    }
    looking = false
  }
  async function act (a: HuntAct) {
    const r = await $fetch<{ ok: true, found?: string, view: HuntView }>(`/api/hunts/${code}/act`, { method: 'POST', headers: headers(), body: a })
    clock(r.view.now)
    view.value = r.view
    return r
  }

  /** Takes a place on the booking, once they said yes to 18 or over; `as` takes over one that was theirs on another phone */
  async function join (name: string, as?: string) {
    const r = await $fetch<{ token: string }>(`/api/hunts/${code}/join`, { method: 'POST', body: { name, adult: HUNT_ADULT_VERSION, ...(as ? { as } : {}) } })
    held = r.token
    keepGroupToken(code, r.token)
    await look(true)
  }

  /** A clip of theirs was shared: one more on the hunt's count, with no body at all. Lost with no signal, and never tried again */
  const sharedClip = () => { $fetch(`/api/hunts/${code}/clip`, { method: 'POST', headers: headers() }).catch(() => {}) }

  let tick: ReturnType<typeof setInterval> | undefined
  let poll: ReturnType<typeof setInterval> | undefined
  const onVisible = () => { if (document.visibilityState === 'visible') look() }
  onMounted(() => {
    look()
    tick = setInterval(() => {
      now.value = Date.now() + ahead
      const v = view.value
      // It starts and ends by the clock: look at that second, not up to 15 later
      if (v && ((v.state === 'soon' && now.value >= Date.parse(v.startsAt)) || (v.state === 'on' && now.value >= Date.parse(v.endsAt)))) look()
    }, 1000)
    poll = setInterval(onVisible, GROUP_POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
  })
  onBeforeUnmount(() => {
    clearInterval(tick)
    clearInterval(poll)
    document.removeEventListener('visibilitychange', onVisible)
  })
  return { view, entry, why, now, act, join, look, sharedClip }
}
