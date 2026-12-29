import { createHash } from 'node:crypto'
import { resendInstance } from '~~/server/utils/drivers'
import { alertTeam } from '~~/server/utils/teamAlert'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'

/**
 * Tells the team something waits or was done (#1089, #1090): the attention
 * addresses by email and the attention phones (D339), once for the same news
 * however often it is tried, through the outbox. `what` goes to phones, so it
 * names no business and nobody. `also` are people with a part of it, each sent
 * theirs alone. False when an email was refused: try the same news again
 */
export async function tellTeam(m: { name: string, ids: string[], title: string, what: string, path: string, text: string, also?: Array<{ to: string, text: string }> }): Promise<boolean> {
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const key = createHash('sha256').update(m.ids.join()).digest('hex').slice(0, 16)
  await alertTeam({ key: `${m.name}:${key}`, title: m.title, what: m.what, path: m.path, base })
  if (!from) return true
  const team = attentionRecipients()
  const mails = [
    ...(team.length ? [{ to: team, text: m.text }] : []),
    // Each to themselves: the outbox holds a whole message when one address isn't allowed
    ...(m.also ?? []).filter(x => !team.some(t => t.toLowerCase() === x.to.toLowerCase())).map(x => ({ to: [x.to], text: x.text }))
  ]
  let told = true
  for (const [i, x] of mails.entries()) {
    const res = await resendInstance.emails.send({ from: `${siteBrand().name} <${from}>`, to: x.to, subject: brandSubject(m.title), text: `${x.text}\n\nAnswer in System: ${base}/admin/${m.path}\n` }, { idempotencyKey: `${m.name}-${key}-${i}` })
    if (res.error && (res.error as { name?: string }).name !== 'missing_api_key') told = false
  }
  return told
}
