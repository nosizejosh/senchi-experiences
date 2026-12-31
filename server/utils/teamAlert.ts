import { attentionPhones } from './attentionPhones'
import { sendToPhone } from './messageLog'
import { safeSubject } from './outbox'
import { contactHash } from './whatsapp'
import { template } from '../../layers/messaging/shared/utils/templates'

/**
 * An alert to the team's own phones (#715, D339), beside its email: by
 * WhatsApp when it is on, else by text, once per number however often the job
 * that raises it runs (`key` is the alert's own, as its email's). With no
 * NUXT_ATTENTION_PHONES nothing goes, as before. It never throws: the email
 * and the work behind it go on. Codes and amounts only, never a guest's
 * name or number.
 */
export async function alertTeam (a: { key: string, title: string, what: string, /** The page to open, after /admin/ */ path: string, base: string }): Promise<void> {
  for (const phone of attentionPhones()) {
    try {
      await sendToPhone({ bookingId: null, code: '', audience: null, kind: 'team_alert', subject: `${a.key}:${contactHash(phone).slice(0, 12)}` }, phone,
        template('team_alert', [a.title, a.what || 'The details are in the back office.'], { link: a.path }),
        `Alert: ${a.title}. ${a.what ? `${a.what} ` : ''}${a.base}/admin/${a.path}`)
    }
    catch (err) {
      console.error(`[alerts] ${a.key} by phone: ${safeSubject((err as Error).message)}`)
    }
  }
}
