/**
 * The planner's side of the AI concierge (#61, D248): whether it is on, the
 * first-use line, and sending one message with the plan on screen. Nothing
 * is fetched until the guest goes to the talk box, and nothing is sent until
 * they type something the planner can't do itself. The answer's amounts come
 * from the quote engine on the server; the planner prices any change again
 * as always (D39). Keeps in the browser: a random id for this browser
 * (`senchi:concierge-device`, counts 5 conversations a day), the open
 * conversation for this occasion in this tab, and that the line was seen.
 */
export interface ConciergeAnswer {
  ended?: 'off' | 'error' | 'limit'
  /** Not sent: the first-use line hadn't been on screen yet (D239); the planner shows it and asks again */
  held?: boolean
  reply?: string
  plan?: { date: string, guests: number, nights?: number, stops: Array<{ product: string, day?: number }>, labels: Record<string, string> }
  link?: { url: string, label: string }
  person?: boolean
  conversation?: { id: string, token?: string }
  turnsLeft?: number
  removed?: string[]
}

const DEVICE_KEY = 'senchi:concierge-device'
const NOTICE_KEY = 'senchi:concierge-notice'

function stored(area: 'local' | 'session', key: string): string | null {
  try {
    return (area === 'local' ? localStorage : sessionStorage).getItem(key)
  }
  catch {
    return null
  }
}
function store(area: 'local' | 'session', key: string, value: string) {
  try {
    (area === 'local' ? localStorage : sessionStorage).setItem(key, value)
  }
  catch {
    /* storage off: kept for this page only */
  }
}

export function useConcierge(theme: () => string) {
  const status = ref<{ on: boolean, keepDays: number, provider: { name: string, country: string } } | null>(null)
  /** Stopped for this page: the limit was reached, so the planner answers as before */
  const stopped = ref(false)
  const busy = ref(false)
  const noticeSeen = ref(true)
  /** The first-use line has been on screen on this page */
  const noticeShown = ref(false)
  let device = ''
  let memoryConversation: { id: string, token: string } | null = null

  onMounted(() => {
    noticeSeen.value = stored('local', NOTICE_KEY) === '1'
    device = stored('local', DEVICE_KEY) ?? ''
    if (!/^[A-Za-z0-9-]{16,64}$/.test(device)) {
      device = crypto.randomUUID()
      store('local', DEVICE_KEY, device)
    }
  })

  /*
   * Asked only when the guest goes to the talk box (or sends before that), never
   * as the page loads: a line appearing late would be the page's largest paint
   * and cost the planner its speed bar (D52). Once a page.
   */
  let asking: Promise<void> | null = null
  function wake(): Promise<void> {
    asking ??= $fetch<{ on: boolean, keepDays: number, provider: { name: string, country: string } }>('/api/concierge/status').then((s) => { status.value = s }).catch(() => {})
    return asking
  }

  const available = computed(() => !!status.value?.on && !stopped.value)

  /** The planner calls this once the line is on screen */
  function shown() {
    noticeShown.value = true
  }

  function seen() {
    noticeSeen.value = true
    store('local', NOTICE_KEY, '1')
  }

  const convoKey = () => `senchi:concierge:${theme()}`
  function conversation(): { id: string, token: string } | null {
    const raw = stored('session', convoKey())
    if (raw) {
      try {
        const c = JSON.parse(raw)
        if (typeof c?.id === 'string' && typeof c?.token === 'string') return c
      }
      catch { /* a broken copy starts a new conversation */ }
    }
    return memoryConversation
  }

  /** One message. Null when it couldn't be answered: the planner then replies as it always has */
  async function ask(message: string, plan: { date: string, guests: number, nights?: number, stops: Array<{ product: string, day?: number }> }): Promise<ConciergeAnswer | null> {
    await wake()
    if (!available.value || busy.value) return null
    // Nothing goes to the provider before the guest has had the line in front of them (D239)
    if (!noticeSeen.value && !noticeShown.value) return { held: true }
    seen()
    busy.value = true
    try {
      const convo = conversation()
      const a = await $fetch<ConciergeAnswer>('/api/concierge/chat', { method: 'POST', body: { theme: theme(), device, ...(convo ? { conversation: convo } : {}), message: message.slice(0, 2000), plan }, timeout: 25_000 })
      if (a.conversation?.token) {
        memoryConversation = { id: a.conversation.id, token: a.conversation.token }
        store('session', convoKey(), JSON.stringify(memoryConversation))
      }
      if (a.ended === 'off') status.value = status.value ? { ...status.value, on: false } : null
      // Past a limit the server answered with the fixed line; after that the planner replies as before on this page
      if (a.ended === 'limit') stopped.value = true
      return a.ended === 'off' || a.ended === 'error' ? null : a
    }
    catch {
      return null
    }
    finally {
      busy.value = false
    }
  }

  return { status, available, busy, noticeSeen, shown, seen, wake, ask }
}
