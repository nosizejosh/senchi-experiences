/**
 * The planner's dock and what it may never cover (#826). The dock is fixed to
 * the bottom and grows and shrinks (a flight still to add, the reply, the line
 * about the AI helper), so nothing here assumes its height:
 * - `dockSpace` is its real height, for the page's bottom padding;
 * - `showNewest()` brings the chat's newest line, with the tiles that answer
 *   it, into the room between the pass, which sticks under the header, and the
 *   dock. When that room is too small the pass gives way (`passUp`): it slides
 *   up under the header, its last stops staying in view longest.
 * docs/code/27-planner.md, "The dock"
 */
/** Clear of the dock; and under the pass, a little less than the space between two lines, so the one before is out of sight */
const GAP = 12
const UNDER_PASS = 10

/** How far the pass slides up, and where the page scrolls to, so the newest line and its tiles sit above the dock. Pure, unit-tested */
export function chatPlace(m: { view: number, header: number, pass: number, dock: number, /** the newest line, from the top of the page */ top: number, bottom: number, /** the end of its tiles; the line's own when there are none */ end: number }): { up: number, y: number } {
  const room = Math.max(0, m.view - m.header - m.dock - GAP - UNDER_PASS)
  // All of it when it fits; else from the line's first words down, unless the line alone is taller than the room: then its last words
  const want = Math.min(m.end - m.top, room)
  const up = Math.round(Math.min(Math.max(0, m.pass + want - room), m.pass))
  const from = m.bottom - m.top > room ? m.bottom - room : m.top
  return { up, y: Math.max(0, Math.round(from - m.header - (m.pass - up) - UNDER_PASS)) }
}

export function usePlannerDock(dock: Ref<HTMLElement | null>, pass: Ref<HTMLElement | null>, chatting: Ref<boolean>) {
  /** Null until measured: the stylesheet's own guess holds the space on the server */
  const height = ref<number | null>(null)
  const passUp = ref(0)
  const dockSpace = computed(() => height.value == null ? undefined : `${height.value}px`)
  let watching: ResizeObserver | null = null

  const parts = () => {
    const line = [...document.querySelectorAll<HTMLElement>('.chat [role="log"] .say')].at(-1)
    return line && dock.value && pass.value ? { line: line.getBoundingClientRect(), tiles: document.querySelector<HTMLElement>('.chat .tiles, .chat .exact')?.getBoundingClientRect(), dock: dock.value.offsetHeight, pass: pass.value.offsetHeight } : null
  }
  function showNewest(smooth = true) {
    const p = chatting.value ? parts() : null
    if (!p) return
    const header = document.querySelector<HTMLElement>('header')?.offsetHeight ?? 0
    const to = chatPlace({ view: window.innerHeight, header, pass: p.pass, dock: p.dock, top: p.line.top + window.scrollY, bottom: p.line.bottom + window.scrollY, end: (p.tiles?.bottom ?? p.line.bottom) + window.scrollY })
    passUp.value = to.up
    const still = !smooth || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // The page may be about to grow by the dock's new space: scroll once that's drawn
    nextTick(() => window.scrollTo({ top: to.y, behavior: still ? 'auto' : 'smooth' }))
  }

  /** The first question is on the page as it opens, so the page moves then only if the dock covers it or the tiles that answer it */
  let answered = false
  onMounted(() => {
    if (!dock.value || !('ResizeObserver' in window)) return
    watching = new ResizeObserver(() => {
      if (dock.value) height.value = dock.value.offsetHeight
      if (!chatting.value) return
      if (answered) return showNewest()
      const p = parts()
      if (p && (p.tiles?.bottom ?? p.line.bottom) > window.innerHeight - p.dock) showNewest(false)
    })
    watching.observe(dock.value)
    if (pass.value) watching.observe(pass.value)
  })
  onBeforeUnmount(() => watching?.disconnect())

  return { dockSpace, passUp, showNewest: () => { answered = true; showNewest() } }
}
