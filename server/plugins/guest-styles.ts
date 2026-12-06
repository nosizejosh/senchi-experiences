/**
 * Guest pages carry their stylesheet inside the HTML (#252, D52).
 *
 * On a slow phone connection the first paint waits for the HTML and then
 * for every stylesheet in <head>: one more round trip of about 150 ms plus
 * the download. Lighthouse's phone profile counted the main stylesheet
 * (about 10 KB compressed) and two component stylesheets as blocking the
 * first paint by up to half a second. Here the main stylesheet, and any
 * other stylesheet the page still links to, is put straight into the page,
 * so the browser can paint as soon as the HTML arrives.
 *
 * Nuxt already puts each component's styles in the page and leaves a
 * <link rel="stylesheet" disabled> for each file, only so the app's code
 * (Vite's preload helper) knows the file is applied and doesn't fetch it
 * again. Chrome's preload scanner ignores `disabled` and fetches every one
 * of them at the highest priority (7 files on the home page), competing
 * with the page and its scripts. With media="not all" as well, the browser
 * skips them while the helper still finds them. Each stylesheet put into
 * the page here gets the same kind of marker.
 *
 * The stylesheet is read once from the built files through the server's
 * own static handler and kept in memory; if that read fails the page keeps
 * its <link> and nothing breaks. Back-office and sign-in pages are left as
 * they are: staff are on laptops and the file is cached between pages.
 */
const STAFF = /^\/(?:(?:fr|es)\/)?(?:admin|signin|signup|forgot-password|reset-password|accept-invitation|logout|403|upgrade|pricing)(?:\/|$)/
// A stylesheet the page still links to (not one of Nuxt's disabled markers)
const LINKED = /<link rel="stylesheet" href="(\/_nuxt\/[\w.-]+\.css)"(?: crossorigin(?:="")?)?>/g

const MARKER = /(<link rel="stylesheet" href="\/_nuxt\/[^"]+\.css") disabled>/g

const cache = new Map<string, Promise<string | null>>()

function readCss(href: string) {
  let p = cache.get(href)
  if (!p) {
    p = $fetch<string>(href, { responseType: 'text' })
      .then(css => (typeof css === 'string' && css.length > 0 && !css.includes('</style') ? css : null))
      .catch(() => null)
    cache.set(href, p)
    // A failed read is tried again on a later page
    p.then((css) => { if (css == null) cache.delete(href) })
  }
  return p
}

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', async (html, { event }) => {
    if (STAFF.test(event.path.split('?')[0] ?? '/')) return
    for (let i = 0; i < html.head.length; i++) {
      for (const m of [...html.head[i]!.matchAll(LINKED)]) {
        const css = await readCss(m[1]!)
        // A disabled <link> stays so the app's code knows the file is already applied and doesn't fetch it again
        if (css) html.head[i] = html.head[i]!.replace(m[0], `<style data-css="${m[1]}">${css}</style><link rel="stylesheet" href="${m[1]}" disabled>`)
      }
      html.head[i] = html.head[i]!.replace(MARKER, '$1 media="not all" disabled>')
    }
  })
})
