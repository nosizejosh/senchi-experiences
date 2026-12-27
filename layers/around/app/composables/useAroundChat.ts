/**
 * One chat in People around from a guest's phone (#982): as the server gives
 * it, and a look for more every five seconds while on screen. Nothing is kept
 * on the phone but what is being typed.
 */
import type { ChatAct, ChatView } from '../../server/utils/aroundChat'

const LOOK_MS = 5_000

export async function useAroundChat(code: string, chat: string, token: string) {
  const at = `/api/bookings/${code}/around/chats/${chat}`
  const asked = useFetch<ChatView>(at, { query: { token }, key: `around-chat-${chat}` })
  const { data: view, error } = asked
  const busy = ref(false)
  let acts = 0

  /** Does one thing; false when it was refused, with the words shown */
  async function act(a: ChatAct): Promise<boolean> {
    if (busy.value) return false
    busy.value = true
    acts++
    try {
      view.value = await $fetch<ChatView>(at, { method: 'POST', body: { token, act: a } })
      return true
    }
    catch (e) {
      useGuestToast().add((e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t reach me. Check your signal and try again.')
      return false
    }
    finally {
      busy.value = false
    }
  }
  async function look() {
    const before = acts
    const v = await $fetch<ChatView>(at, { query: { token } }).catch(() => null)
    if (v && before === acts && !busy.value) view.value = v
  }
  /** What is on screen has been read; quietly, and again when more comes */
  const read = () => { void $fetch(at, { method: 'POST', body: { token, act: { do: 'read' } } }).catch(() => {}) }

  let poll: ReturnType<typeof setInterval> | undefined
  const onVisible = () => { if (document.visibilityState === 'visible' && view.value?.open) void look() }
  const theirs = () => view.value?.messages.filter(m => !m.mine).length ?? 0
  onMounted(() => {
    if (theirs()) read()
    poll = setInterval(onVisible, LOOK_MS)
    document.addEventListener('visibilitychange', onVisible)
  })
  watch(theirs, (n, was) => { if (import.meta.client && n > was) read() })
  onBeforeUnmount(() => {
    clearInterval(poll)
    document.removeEventListener('visibilitychange', onVisible)
  })
  // Last: a hook set after an await in here is never run (as in useAround)
  await asked
  return { view, error, busy, act }
}
