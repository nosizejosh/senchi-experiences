/**
 * Guest pages render without Nuxt UI's <UApp> (#243); back-office pages
 * need it. Moving between the two in the browser would briefly render the
 * back office without it (tooltips and toasts fail), so crossing between
 * the guest site and the back office loads the page afresh. Rare: the
 * Staff sign in link, or a staff member opening the site from the back office.
 * It also turns page transitions on between guest pages only (#113).
 */
export default defineNuxtRouteMiddleware((to, from) => {
  if (import.meta.server || to.path === from.path) return
  const wasGuest = from.meta.layout === 'guest'
  const isGuest = to.meta.layout === 'guest'
  // The host app (#66) is a shell of its own too
  const shell = (layout: unknown) => layout === 'guest' || layout === 'host' ? layout : 'backoffice'
  if (shell(from.meta.layout) !== shell(to.meta.layout) && from.matched.length) return navigateTo(to.fullPath, { external: true })
  // Page transitions only between guest pages (#113, D95): the back office changes page at once
  to.meta.viewTransition = isGuest && wasGuest
})
