import { cspHeader, cspMode } from '../utils/csp'

/**
 * Content security policy on every HTML page (D109, #51), with the page's own
 * inline scripts listed by hash (server/utils/csp.ts).
 *
 * Named "0." so it loads, and its hook runs, before compress-html.ts: the
 * hashes are taken from the finished page while it is still text.
 * `NUXT_CSP=report-only` (or `off`) changes it on Railway without a deploy.
 */
export default defineNitroPlugin((nitro) => {
  const mode = cspMode()
  if (mode === 'off') return
  let warned = false
  nitro.hooks.hook('render:response', (response) => {
    const type = String(response.headers?.['content-type'] ?? '')
    if (!type.includes('text/html')) return
    if (typeof response.body !== 'string') {
      if (!warned) { warned = true; console.warn('[csp] a page was already encoded before its policy could be added; no policy sent') }
      return
    }
    const header = cspHeader(response.body, mode)
    if (header) response.headers = { ...response.headers, [header.name]: header.value }
  })
})
