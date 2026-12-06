import { htmlFor } from '../../lib/manualDoc'

/**
 * GET /api/manual/:slug (#332, D92): one page for a reader allowed to read
 * it. A page they may not read is 404, the same as one that doesn't exist,
 * so its existence isn't disclosed. Links to pages they may not read come
 * back as plain words.
 */
export default defineEventHandler(async (event) => {
  const { pages, slugs } = await readableManual(event)
  const page = pages.find(p => p.slug === getRouterParam(event, 'slug'))
  if (!page) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const i = pages.indexOf(page)
  const near = (p?: typeof page) => (p ? { slug: p.slug, title: p.title } : null)
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    headings: page.headings.map(({ id, text, level }) => ({ id, text, level })),
    html: htmlFor(page, slugs),
    prev: near(pages[i - 1]),
    next: near(pages[i + 1])
  }
})
