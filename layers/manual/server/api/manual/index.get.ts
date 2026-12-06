import { headingsFor, manualFor } from '../../lib/manualDoc'

/**
 * GET /api/manual (#332, D92): the manual pages the caller may read, with
 * the sections they may see, for navigation and search. `?for=<route>` adds
 * the section for that page of the app (the "?" button), from the feature
 * map. Signed out: 401. Pages and sections the caller may not read are never
 * listed.
 */
export default defineEventHandler(async (event) => {
  const { readers, pages, slugs, featureMap } = await readableManual(event)
  const route = getQuery(event).for
  let match = typeof route === 'string' && route.startsWith('/') ? manualFor(route, featureMap, slugs) : null
  if (match?.anchor) {
    const page = pages.find(p => p.slug === match!.slug)!
    if (!headingsFor(page, readers).some(h => h.id === match!.anchor)) match = { ...match, anchor: null }
  }
  return {
    pages: pages.map(p => ({ slug: p.slug, title: p.title, order: p.order, description: p.description, headings: headingsFor(p, readers).map(({ id, text, level, description }) => ({ id, text, level, description })) })),
    match
  }
})
