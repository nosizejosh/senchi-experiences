import { cspHeader, cspMode, policyScripts } from '../utils/csp'
import { maskPath } from '../utils/keyedPaths'

/**
 * Content security policy on every HTML page (D109, #51).
 *
 * Only the scripts Nuxt and unhead put in `<head>` and after the app
 * (`bodyAppend`) are listed by hash: the config, the import map, the PWA
 * prompt. The app's own markup (`body`, and teleports in `bodyPrepend`) is
 * never hashed, so a script that reached the server-rendered app (say through
 * v-html of catalogue text) would still be refused.
 *
 * Named "zz." so its render:html listener runs after the other plugins'
 * (guest-styles, guest-preloads) have finished changing the head. The header
 * is set in render:response, which doesn't need the body, so compression
 * order doesn't matter. `NUXT_CSP=report-only` or `off` on Railway changes
 * it without a code change (the service restarts).
 */
export default defineNitroPlugin((nitro) => {
  const mode = cspMode()
  if (mode === 'off') return
  nitro.hooks.hook('render:html', (html, { event }) => {
    event.context.cspScripts = policyScripts(html)
  })
  nitro.hooks.hook('render:response', (response, { event }) => {
    const type = String(response.headers?.['content-type'] ?? '')
    if (!type.includes('text/html')) return
    const scripts = event.context.cspScripts as string | undefined
    if (scripts == null) {
      console.warn(`[csp] ${maskPath(event.path.split('?')[0]!)}: an HTML page that didn't pass through render:html; no policy sent`)
      return
    }
    const header = cspHeader(scripts, mode)
    if (header) response.headers = { ...response.headers, [header.name]: header.value }
  })
})
