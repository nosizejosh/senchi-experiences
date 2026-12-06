import { manualFor } from '../../lib/manualDoc'

/**
 * GET /api/manual (#332, D92): the manual pages the caller may read, with
 * their sections for navigation and search. `?for=<route>` adds the section
 * for that page of the app (the "?" button), from the feature map.
 * Signed out: 401. Pages the caller may not read are never listed.
 */
export default defineEventHandler(async (event) => {
  const { pages, slugs, featureMap } = await readableManual(event)
  const route = getQuery(event).for
  return {
    pages: pages.map(({ slug, title, order, description, headings }) => ({ slug, title, order, description, headings })),
    match: typeof route === 'string' && route.startsWith('/') ? manualFor(route, featureMap, slugs) : null
  }
})
