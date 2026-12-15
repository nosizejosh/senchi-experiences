import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { AI_ASSISTANTS, type AiAssistant } from '../../../shared/utils/aiTraffic'

/**
 * POST /api/visits/ai { assistant } (#122, D113): a guest's browser says, once
 * a tab, that its first page came from an AI assistant. Public and counted
 * only: the body names one of the known assistants and nothing else is read
 * or kept (no address, user agent or page). 10 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`ai-visit:${clientIp(event)}`, 10, 60_000)) {
    setResponseStatus(event, 204)
    return null
  }
  const body = await readBody<{ assistant?: unknown }>(event).catch(() => null)
  const assistant = typeof body?.assistant === 'string' ? body.assistant : ''
  if (!(AI_ASSISTANTS as readonly string[]).includes(assistant)) throw createError({ statusCode: 400, statusMessage: 'Unknown assistant.' })
  await countAi('visit', assistant as AiAssistant)
  setResponseStatus(event, 204)
  return null
})
