/**
 * Guest pages render without Nuxt UI's <UApp> (#243); back-office pages
 * need it. Moving between the two in the browser would briefly render the
 * back office without it (tooltips and toasts fail), so crossing between
 * the guest site and the back office loads the page afresh. Rare: the
 * Staff sign in link, or a staff member opening the site from the back office.
 */
export default defineNuxtRouteMiddleware((to, from) => {
  if (import.meta.server || to.path === from.path) return
  const wasGuest = from.meta.layout === 'guest'
  const isGuest = to.meta.layout === 'guest'
  if (wasGuest !== isGuest && from.matched.length) return navigateTo(to.fullPath, { external: true })
})
