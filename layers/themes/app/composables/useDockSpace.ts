/**
 * The room a page's fixed bottom bar (its dock) takes from the end of the page
 * (#841). A dock covers whatever is last on the page, and that is the guest
 * layout's footer, not the page's own content: so the page says how tall its
 * dock is, as `--dock` on <html>, and the footer keeps that much under its
 * links. The server draws `guess` until the dock is measured; `on` false (no
 * dock on this page just now) keeps none. docs/code/27-planner.md, "The dock"
 */
export function useDockSpace(dock: Ref<HTMLElement | null>, o: { guess: string, on?: MaybeRefOrGetter<boolean> }) {
  /** Null until measured */
  const height = ref<number | null>(null)
  const space = computed(() => toValue(o.on ?? true) ? height.value == null ? o.guess : `${height.value}px` : '0px')
  useHead(() => ({ htmlAttrs: { style: `--dock: ${space.value}` } }))
  if (import.meta.client) {
    let watching: ResizeObserver | null = null
    // The dock can come and go with the page's state (a locked plan, an album not open yet)
    watch(dock, (el) => {
      watching?.disconnect()
      if (!el || !('ResizeObserver' in window)) return
      watching = new ResizeObserver(() => { height.value = el.offsetHeight })
      watching.observe(el)
    }, { flush: 'post', immediate: true })
    onBeforeUnmount(() => watching?.disconnect())
  }
}
