import { v1ExperienceBySlug } from '../../../utils/v1Read'

/**
 * GET /api/v1/experiences/:slug — public (#118): one published product with
 * its schedule and what's on file about who runs it. `v1ExperienceBySlug()`
 * reads the site's own public API without cookies, so a draft is never
 * returned; the MCP server's get_experience uses the same (#120).
 */
export default defineEventHandler(async (event) => {
  const answer = await v1ExperienceBySlug(getRouterParam(event, 'slug') ?? '', geoSite(event).origin)
  setHeader(event, 'cache-control', 'public, max-age=300')
  return answer
})
