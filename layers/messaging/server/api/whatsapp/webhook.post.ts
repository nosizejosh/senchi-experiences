import { verifyWhatsAppSignature, whatsappSettings } from '~~/server/utils/whatsapp'
import { readIdPairs, readNotices } from '../../../shared/utils/webhookNotice'
import { storeNotices } from '../../utils/whatsappEvents'
import { keepIdPairs } from '../../utils/whatsappIds'

/**
 * POST /api/whatsapp/webhook — public, guarded by Meta's signature over the
 * raw body (D27 rule 1), as Paystack's notices are (D71): checked, stored
 * once by Meta's own id with no number or name, answered 200, and processed
 * by a job. 404 while WhatsApp is off (#43).
 */
export default defineEventHandler(async (event) => {
  const s = whatsappSettings()
  if (!s.on) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const raw = await readRawBody(event, false)
  if (!raw) throw createError({ statusCode: 400, statusMessage: 'Empty request body' })
  const body = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as unknown as string)
  if (!verifyWhatsAppSignature(body, getHeader(event, 'x-hub-signature-256'), s.appSecret)) throw createError({ statusCode: 401, statusMessage: 'Bad signature' })
  let payload: unknown
  try {
    payload = JSON.parse(body.toString('utf8'))
  }
  catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON payload' })
  }
  // First, so a STOP in the same notice already counts for both ways we know them (#1350)
  await keepIdPairs(readIdPairs(payload, s.phoneNumberId))
  await storeNotices(readNotices(payload, s.phoneNumberId))
  return { received: true }
})
