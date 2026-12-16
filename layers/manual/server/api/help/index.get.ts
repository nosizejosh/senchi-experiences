/**
 * GET /api/help[?q=] (#334, D183): guest help's topics and questions, with
 * each answer's first paragraph. Public by design: it serves only the manual
 * pages written for guests (`audience: [guest]`), never a staff page.
 */
import { searchHelp } from '../../lib/guestHelp'

export default defineEventHandler(async (event) => {
  const raw = getQuery(event).q
  const q = typeof raw === 'string' ? raw.slice(0, 80) : ''
  const topics = searchHelp(await loadGuestHelp(), q)
  setHeader(event, 'cache-control', 'public, max-age=600')
  return {
    q,
    topics: topics.map(t => ({ slug: t.slug, title: t.title, blurb: t.blurb, questions: t.questions.map(x => ({ slug: x.slug, question: x.question, answer: x.answer })) }))
  }
})
