/**
 * Guest pages go out without <link rel="modulepreload"> or "prefetch" hints
 * (#239, D53).
 *
 * The page is server-rendered, so the guest can read it before any script
 * runs. On a slow phone connection (most of Ghana's mobile data), preload
 * hints make the browser fetch about 200 KB of scripts at high priority at
 * the same time as the stylesheet, which delays the first paint by about
 * half a second; Lighthouse's phone profile measured 2.6 s to first paint
 * with them and 2.0 s without. The scripts still load straight after (the
 * entry imports them), so the page becomes interactive a moment later
 * instead. Prefetch hints (about 45 files for pages the guest may never
 * open) kept the connection busy for seconds after the page was ready;
 * links now fetch their page's code when hovered or touched (NuxtLink
 * prefetchOn: interaction in nuxt.config.ts), and the service worker keeps
 * what was fetched. Back-office and sign-in pages keep the hints: staff are
 * on laptops and need the app quickly.
 */
const STAFF = /^\/(?:(?:fr|es)\/)?(?:admin|signin|signup|forgot-password|reset-password|accept-invitation|logout|403|upgrade|pricing)(?:\/|$)/

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html, { event }) => {
    if (STAFF.test(event.path.split('?')[0] ?? '/')) return
    html.head = html.head.map(h => h.replace(/<link rel="(?:modulepreload|prefetch)"[^>]*>/g, ''))
  })
})
