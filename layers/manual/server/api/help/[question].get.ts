/**
 * GET /api/help/:question (#334, D183): one guest help answer, its topic and
 * the other questions in it. Public by design: guest pages only; 404 for
 * anything else.
 */
import { findQuestion } from '../../lib/guestHelp'

export default defineEventHandler(async (event) => {
  const slug = String(getRouterParam(event, 'question') ?? '')
  const found = /^[a-z0-9-]{1,120}$/.test(slug) ? findQuestion(await loadGuestHelp(), slug) : null
  if (!found) throw createError({ statusCode: 404, statusMessage: 'No such question' })
  setHeader(event, 'cache-control', 'public, max-age=600')
  const { topic, question } = found
  return {
    topic: { slug: topic.slug, title: topic.title },
    question: { slug: question.slug, question: question.question, answer: question.answer, html: question.html, words: question.words },
    also: topic.questions.filter(x => x.slug !== slug).map(x => ({ slug: x.slug, question: x.question }))
  }
})
