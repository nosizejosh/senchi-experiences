/**
 * Guest pages leave the icon library alone (#1175, D53).
 *
 * @nuxt/icon's own plugin fetches its runtime, @iconify/vue and the back
 * office's bundled icons on every page once the browser is idle, so that the
 * first icon drawn later appears at once. Guest pages draw their icons as
 * <svg>, so there it is about 11 KB for nothing. The plugin asks for `mode`
 * only to decide on that fetch: it reads "svg" on a guest page, and the real
 * mode is back before anything is drawn. A guest page that does draw an icon
 * still can: the component fetches the library when it needs it. Crossing to
 * the back office loads the page afresh (shell-switch.global.ts), where
 * nothing changes. `scripts/guest-scripts.mjs` fails if the library comes back.
 */
export default defineNuxtPlugin({
  name: 'guest-icons',
  enforce: 'pre',
  setup(nuxtApp) {
    if (document.documentElement.dataset.mode !== 'guest') return
    const icon = useAppConfig().icon as { mode?: string }
    const mode = icon.mode
    icon.mode = 'svg'
    nuxtApp.hook('app:created', () => { icon.mode = mode })
  }
})
