/**
 * A scout who signs in goes to their own screens (#1102, D441). A page load is
 * sent there by the server (1.org-context.ts); this covers moving inside the
 * app, which is how signing in ends. Asked once for each back office opened.
 * Only the back office's pages load it (nuxt.config.ts here): the planner has
 * no room for another line on every page (#1166).
 */
export default defineNuxtRouteMiddleware(async (to, from) => {
  if (import.meta.server || !to.path.startsWith('/admin')) return
  const slug = to.path.split('/')[2]
  if (from.path.startsWith('/admin') && from.path.split('/')[2] === slug) return
  const mine = await $fetch<{ slug: string | null }>('/api/scout/me').catch(() => null)
  if (mine?.slug && (!slug || slug === mine.slug)) return navigateTo(`/scout/${mine.slug}`, { external: true })
})
