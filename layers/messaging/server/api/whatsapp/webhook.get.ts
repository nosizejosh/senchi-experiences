import { createHash, timingSafeEqual } from 'node:crypto'
import { whatsappSettings } from '~~/server/utils/whatsapp'

const digest = (s: string) => createHash('sha256').update(s).digest()

/**
 * GET /api/whatsapp/webhook — public, guarded by our verify token (D27 rule
 * 1). Meta calls it once when the webhook is set up and expects its challenge
 * back. 404 while WhatsApp is off (#43).
 */
export default defineEventHandler((event) => {
  const s = whatsappSettings()
  if (!s.on) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const q = getQuery(event)
  const token = String(q['hub.verify_token'] ?? '')
  const challenge = String(q['hub.challenge'] ?? '')
  if (q['hub.mode'] !== 'subscribe' || !/^[\w-]{1,200}$/.test(challenge) || !timingSafeEqual(digest(token), digest(s.verifyToken))) throw createError({ statusCode: 403, statusMessage: 'Not allowed' })
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return challenge
})
