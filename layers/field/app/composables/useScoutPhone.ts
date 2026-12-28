import type { FieldPhotoView } from '../../shared/utils/packs'
import { DO, holds, isLater, withWaiting, type Doing, type Queued, type Stuck, type Undone } from '../../shared/utils/phoneQueue'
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
  const others = computed(() => home.value ? allQueued.value.length + allStuck.value.length - queue.value.length - stuck.value.length : 0)
  const prospects = computed(() => withWaiting(home.value?.prospects ?? [], queue.value))

  async function reread() {
    allQueued.value = await scoutStore.queue(slug)
    allStuck.value = await scoutStore.stuck(slug)
  }

  async function request(e: Queued): Promise<Response | null> {
    const headers: Record<string, string> = { 'x-scout': e.user }
    let body: string | FormData | undefined
    if (e.kind === 'photo') {
      const blob = await scoutStore.photo(e.send.photo.id)
      // Its picture is gone from the phone: nothing is left to send
      if (!blob) return null
      body = new FormData()
      body.set('id', e.send.photo.id)
      body.set('kind', e.send.photo.kind)
      if (e.send.photo.takenBy) body.set('takenBy', e.send.photo.takenBy)
      body.set('photo', blob, 'photo.jpg')
    }
    else if ('body' in e.send) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(e.send.body)
    }
    return await fetch(`${API}/${e.send.path}`, { method: e.send.method, headers, body, signal: AbortSignal.timeout(e.kind === 'photo' ? 90_000 : 30_000) })
  }

  /** Sends what waits, in order. A refusal is kept for the scout to settle, never dropped; no answer leaves it waiting. The same as public/scout/sw.js */
  async function send(user: string) {
    held.value = ''
    const holding: Queued[] = (await scoutStore.stuck(slug)).filter(s => s.user === user).map(s => s.entry)
    for (const e of (await scoutStore.queue(slug)).filter(q => q.user === user)) {
      if (holding.some(h => h.prospect === e.prospect && holds(h.kind, e.kind))) continue
      const res = await request(e)
      if (!res || res.ok || (e.kind === 'photo-off' && res.status === 404)) { await scoutStore.done(e); continue }
      const answer = await res.json().catch(() => ({})) as Answer
      if (res.status === 429) {
        held.value = answer.statusMessage ?? ''
        holding.push(e)
        continue
      }
      if (isLater(res.status)) return
      holding.push(e)
      await scoutStore.refused({ seq: e.seq, slug, user, entry: e, said: answer.statusMessage || 'We couldn\'t take this one.', reason: answer.data?.reason ?? '', now: answer.data?.now ?? null, theirs: answer.data?.prospect ?? null })
    }
  }

  let busy = false
  let again = false
  async function refresh(): Promise<void> {
    if (busy) { again = true; return }
    busy = true
    again = false
    try {
      const user = home.value?.user
      if (user && queue.value.length) await (navigator.locks ? navigator.locks.request(SEND_TAG, () => send(user)) : send(user))
      const now = await $fetch<ScoutHome>(`${API}/home`)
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
      await reread().catch(() => {})
    }
    busy = false
    // Asked for meanwhile, by the signal coming back or something new: once more, whatever this one met
    if (again) await refresh()
  }

  /** Kept on the phone first, with its pictures, then sent */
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
    await reread()
    // Sent by the browser when the signal returns, even with the app closed, where it can
    const reg = await navigator.serviceWorker?.getRegistration('/scout/').catch(() => undefined) as (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }) | undefined
    if (allQueued.value.length) await reg?.sync?.register(SEND_TAG).catch(() => {})
    void refresh()
  }

  /** The page's worker: it opens with no signal, and sends with the app closed */
  async function setUpPhone() {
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

  return { home, queue, stuck, others, prospects, state, held, act, photoOff, sendAgain, takeOff }
}
export type ScoutPhone = ReturnType<typeof useScoutPhone>
