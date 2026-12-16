import { v1ThemeBySlug } from '../../../utils/v1Read'

/**
 * GET /api/v1/themes/:slug — public (#118): one occasion with its policy,
 * suggested stops and guest prices. `v1ThemeBySlug()` reads the site's own
 * public theme API (no cookies, so never a preview) and keeps only v1's
 * fields; the MCP server's get_occasion uses the same (#120).
 */
export default defineEventHandler(async (event) => {
  const answer = await v1ThemeBySlug(getRouterParam(event, 'slug') ?? '', geoSite(event).origin)
  setHeader(event, 'cache-control', 'public, max-age=300')
  return answer
})
