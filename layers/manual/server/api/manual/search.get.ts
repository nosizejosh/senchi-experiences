import { readableBlocks, searchBlocks } from '../../lib/manualSearch'

/**
 * GET /api/manual/search?q= (#666): the sections the caller may read
 * whose text has the words, best first, each with the sentence that matches.
 * Only pages and sections for this reader are searched (D92), so a staff
 * section's words never show for a tester. Signed out: 401.
 */
export default defineEventHandler(async (event) => {
  const q = String(getQuery(event).q ?? '').slice(0, 200)
  const { readers, pages } = await readableManual(event)
  if (!q.trim()) return { results: [] }
  const results = searchBlocks(readableBlocks(pages, readers), q, { prefix: true, limit: 20 })
  return { results: results.map(({ slug, anchor, page, heading, sentence, matched, terms }) => ({ slug, anchor, page, heading, sentence, matched, terms })) }
})
