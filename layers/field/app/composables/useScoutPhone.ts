import type { FieldPhotoView } from '../../shared/utils/packs'
import type { FieldHome, ScoutReportView } from '../../shared/utils/fieldReports'
import { DO, fieldWithWaiting, goesFirst, inOrder, isField, isLater, placesWithWaiting, withWaiting, type Delivered, type Doing, type Queued, type Stuck, type Undone } from '../../shared/utils/phoneQueue'
import type { ProspectView } from '../../shared/utils/scouts'
import type { OurPlaceView } from '../../shared/utils/starter'
import type { KeptPhoto, ScoutHome } from '../utils/scoutStore'

/**
 * Scout mode's data on one phone (#1103, D443): what the server last gave,
 * what waits to be sent and what it refused. Everything a scout does goes
 * into the phone first (`act`) and is sent at once or when the signal is
 * back: by this page, or by its worker with the app closed.
 */
const SEND_TAG = 'senchi-scout-send'
type Answer = { statusMessage?: string, data?: { reason?: string, now?: Record<string, unknown>, prospect?: string } }

export function useScoutPhone(slug: string) {
  const API = `/api/scout/${slug}`
  const home = shallowRef<ScoutHome | null>(null)
  const allQueued = shallowRef<Queued[]>([])
  const allStuck = shallowRef<Stuck[]>([])
  const state = ref<'loading' | 'ok' | 'offline' | 'signed-out' | 'not-yours'>('loading')
  /** Why something waits though there is signal: the day's most, or too many photos at once */
  const held = ref('')

  const queue = computed(() => allQueued.value.filter(q => q.user === home.value?.user))
  const stuck = computed(() => allStuck.value.filter(q => q.user === home.value?.user))
  /** Another scout's, on the same phone: sent only once they sign in here again */
  const unsent = computed(() => allQueued.value.length + allStuck.value.length)
  const others = computed(() => unsent.value - queue.value.length - stuck.value.length)
  const prospects = computed(() => withWaiting(home.value?.prospects ?? [], queue.value))

  const places = computed(() => placesWithWaiting(home.value?.starter ?? [], home.value?.ours ?? [], queue.value))
  const field = computed(() => fieldWithWaiting(home.value?.field, queue.value))

  /**
   * Safety reports nobody has heard of: waiting, or refused (#1108). Theirs;
   * and on a phone we no longer know the scout of, whoever's: it says so with
   * the numbers to ring rather than go quiet.
   */
  const unheard = computed(() => [...allQueued.value, ...allStuck.value.map(s => s.entry)].filter(e => !home.value || e.user === home.value.user)
    .flatMap((e): ScoutReportView[] => e.kind === 'report' && e.send.body.kind === 'safety' ? [{ id: e.send.body.id, kind: 'safety', urgency: 'now', at: e.at, state: 'waiting' }] : []))
  /** The numbers to ring, kept past the rest: a scout taken off the list may be out there still */
  const emergency = shallowRef<FieldHome['emergency']>([])
  const NUMBERS = 'senchi-scout-numbers'
  watch(() => home.value?.field?.emergency, (now) => {
    if (!now?.length) return
    emergency.value = now
    try { localStorage.setItem(NUMBERS, JSON.stringify(now)) }
    catch { /* a phone that keeps nothing still has them while the page is open */ }
  })

  /** Counts what of the field was taken, to know an answer asked for before it from one after */
  let fieldTaken = 0
  async function reread() {
    allQueued.value = await scoutStore.queue(slug)
    allStuck.value = await scoutStore.stuck(slug)
  }

  const isPicture = (e: Queued) => e.kind === 'photo' || e.kind === 'report-photo'
  /** One thing as the request it is; null when its picture is no longer on the phone */
  async function request(e: Queued): Promise<Response | null> {
    const headers: Record<string, string> = { 'x-scout': e.user }
    let body: string | FormData | undefined
    if (isPicture(e)) {
      const blob = await scoutStore.photo(e.send.photo.id)
      if (!blob) return null
      body = new FormData()
      body.set('id', e.send.photo.id)
      if (e.kind === 'photo') {
        body.set('kind', e.send.photo.kind)
        if (e.send.photo.takenBy) body.set('takenBy', e.send.photo.takenBy)
      if (e.send.told) body.set('told', e.send.told === 'host' ? '2' : '1')
      }
      body.set('photo', blob, 'photo.jpg')
    }
    else if ('body' in e.send) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(e.send.body)
    }
    return await fetch(`${API}/${e.send.path}`, { method: e.send.method, headers, body, signal: AbortSignal.timeout(isPicture(e) ? 90_000 : 30_000) })
  }

  /** A refusal is kept for the scout to settle, never dropped; no answer leaves it waiting. The same as `deliver` in public/scout/sw.js */
  async function deliver(e: Queued): Promise<Delivered> {
    if (!await scoutStore.waits(e.seq)) return 'done'
    let res: Response | null
    try { res = await request(e) }
    catch (err) {
      // A photo too big for this signal waits; the rest still go
      if (isPicture(e) && (err as Error).name === 'TimeoutError') return 'held'
      throw err
    }
    if (res?.ok || (e.kind === 'photo-off' && res?.status === 404)) {
      await scoutStore.done(e, res.ok ? await res.json().catch(() => undefined) as ProspectView | OurPlaceView | FieldHome | undefined : undefined)
      if (isField(e.kind)) fieldTaken++
      return 'done'
    }
    const answer: Answer = res ? await res.json().catch(() => ({})) : { statusMessage: 'Its picture is no longer on this phone. Take it again.', data: { reason: 'gone' } }
    if (answer.data?.reason === 'cleared') {
      await scoutStore.forget(slug, e.user, e.prospect)
      return 'done'
    }
    if (res && isLater(res.status)) {
      if (res.status === 401 || res.status === 403) return 'stop'
      held.value = res.status === 429 ? answer.statusMessage ?? '' : 'We couldn\'t take it just now. It\'s tried again every minute.'
      return answer.data?.reason === 'day' ? 'full' : 'held'
    }
    await scoutStore.refused({ seq: e.seq, slug, user: e.user, entry: e, said: answer.statusMessage || 'We couldn\'t take this one.', reason: answer.data?.reason ?? '', now: answer.data?.now ?? null, theirs: answer.data?.prospect ?? null })
    return 'refused'
  }
  async function send(user: string) {
    held.value = ''
    const own = <T extends { user: string }>(list: T[]) => list.filter(x => x.user === user)
    await inOrder(own(await scoutStore.queue(slug)), own(await scoutStore.stuck(slug)).map(x => x.entry), deliver)
  }

  /**
   * What goes first, past a send that is already on its way (#1108): a photo
   * can take a minute and a half on a weak signal, and somebody hurt can't
   * wait for it. Sent twice is sent once, so it needs no turn of its own.
   */
  async function sendFirst(user: string) {
    const mine = (await scoutStore.queue(slug)).filter(e => e.user === user && goesFirst(e.kind))
    if (!mine.length) return
    await inOrder(mine, (await scoutStore.stuck(slug)).filter(s => s.user === user).map(s => s.entry), deliver)
    const [kept] = await Promise.all([scoutStore.home(slug), reread()])
    if (kept?.user === home.value?.user) home.value = kept
  }

  let busy = false
  let again = false
  async function refresh(): Promise<void> {
    if (busy) {
      again = true
      if (home.value) await sendFirst(home.value.user).catch(() => {})
      return
    }
    busy = true
    again = false
    try {
      const user = home.value?.user
      if (user && queue.value.length) await sendFirst(user)
      if (user && queue.value.length) await (navigator.locks ? navigator.locks.request(SEND_TAG, () => send(user)) : send(user))
      const taken = fieldTaken
      const now = await $fetch<ScoutHome>(`${API}/home`)
      // Something went first while this was on its way: what the phone was told then is newer
      if (taken !== fieldTaken) {
        const kept = await scoutStore.home(slug)
        if (kept?.user === now.user && kept.field) now.field = kept.field
      }
      await scoutStore.keepHome(slug, now)
      const seen = await Promise.all([scoutStore.queue(slug), scoutStore.stuck(slug)])
      // All at once, so what was just sent never blinks out of the list
      home.value = now
      ;[allQueued.value, allStuck.value] = seen
      state.value = 'ok'
      // Someone else was signed in when this began: what waits is now the right person's
      if (now.user !== user && queue.value.length) again = true
    }
    catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 401) state.value = 'signed-out'
      else if (status === 403) {
        state.value = 'not-yours'
        home.value = null
        await scoutStore.dropHome(slug)
      }
      else state.value = 'offline'
      // What did get through is in the kept list; it leaves the queue and joins the list on the screen together
      const kept = home.value ? await scoutStore.home(slug).catch(() => null) : null
      const seen = await Promise.all([scoutStore.queue(slug), scoutStore.stuck(slug)]).catch(() => null)
      if (kept) home.value = kept
      if (seen) [allQueued.value, allStuck.value] = seen
    }
    busy = false
    // Asked for meanwhile, by the signal coming back or something new: once more, whatever this one met
    if (again) await refresh()
  }

  /** Kept on the phone first, with its pictures, then sent. Throws when the phone can't keep it: the screen says so and leaves the form as it is */
  async function act(prospect: { id: string, name: string }, doing: Doing[], photos: Array<Omit<KeptPhoto, 'prospect'>> = []) {
    const user = home.value?.user
    if (!user || !doing.length) return
    const at = new Date().toISOString()
    await scoutStore.add(doing.map(d => ({ ...d, slug, user, at, prospect: prospect.id, name: prospect.name }) as Undone), photos.map(p => ({ ...p, prospect: prospect.id })))
    await settled()
  }
  /** One not sent yet goes from the phone; the server is told as well, since it may be on its way there */
  async function photoOff(prospect: { id: string, name: string }, photo: FieldPhotoView) {
    const waiting = queue.value.find(q => q.kind === 'photo' && q.send.photo.id === photo.id)
    if (waiting) await scoutStore.done(waiting)
    await act(prospect, [DO.photoOff(prospect.id, photo)])
  }
  /** Sent again, as it is or put right */
  async function sendAgain(e: Queued) {
    await scoutStore.again(e)
    await settled()
  }
  async function takeOff(s: Stuck) {
    await scoutStore.takeOff(s)
    await settled()
  }
  async function settled() {
    await reread().catch(() => {})
    // Sent by the browser when the signal returns, even with the app closed, where it can
    const reg = await navigator.serviceWorker?.getRegistration('/scout/').catch(() => undefined) as (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }) | undefined
    if (allQueued.value.length) await reg?.sync?.register(SEND_TAG).catch(() => {})
    void refresh()
  }

  /** The page's worker: it opens with no signal, and sends with the app closed */
  async function setUpPhone() {
    // So the phone doesn't clear it to make room
    void navigator.storage?.persist?.().catch(() => {})
    if (!('serviceWorker' in navigator)) return
    try {
      const reg = await navigator.serviceWorker.register('/scout/sw.js', { scope: '/scout/' })
      // Its own, by name: `ready` can answer with the guest app's worker, which covers this page too until ours has started
      const worker = reg.active ?? await new Promise<ServiceWorker>((resolve) => {
        const w = (reg.installing ?? reg.waiting)!
        w.addEventListener('statechange', () => { if (w.state === 'activated') resolve(w) })
      })
      const keep = () => (reg.active ?? worker).postMessage({ type: 'keep', page: location.href, files: [...new Set([...performance.getEntriesByType('resource').map(r => r.name), ...[...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet],link[rel=modulepreload],link[rel=preload]')].map(l => l.href), ...[...document.querySelectorAll<HTMLScriptElement>('script[src]')].map(s => s.src)])] })
      watch(state, (s) => { if (s === 'ok') setTimeout(keep, 1500) }, { immediate: true })
      navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'sent') void refresh() })
    }
    catch { /* a browser that keeps nothing still works while there is signal */ }
  }

  let timer: ReturnType<typeof setInterval> | undefined
  const wake = () => { if (document.visibilityState === 'visible') void refresh() }
  onMounted(async () => {
    try { emergency.value = JSON.parse(localStorage.getItem(NUMBERS) ?? '[]') }
    catch { /* none kept */ }
    home.value = await scoutStore.home(slug).catch(() => null)
    await reread().catch(() => {})
    await refresh()
    await setUpPhone()
    timer = setInterval(wake, 60_000)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', wake)
    window.removeEventListener('online', wake)
  })

  return { home, queue, stuck, others, unsent, prospects, places, field, unheard, emergency, state, held, act, photoOff, sendAgain, takeOff }
}
export type ScoutPhone = ReturnType<typeof useScoutPhone>
