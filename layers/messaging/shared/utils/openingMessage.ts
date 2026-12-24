/** What someone who asked to hear about an occasion is told when it opens (#715, D339). Pure and unit-tested */
import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import { template } from './templates'

/** The words someone ticked name texts: a yes to WhatsApp isn't a yes to those (D339) */
export const agreedToTexts = (wording: string | null) => /\b(texts?|sms)\b/i.test((wording ?? '').split('\n')[0]!)

export function openingMessage(a: { occasion: string, slug: string, base: string, appName: string }): { template: WhatsAppTemplate, sms: string, subject: string, text: string } {
  const link = `${a.base}/${a.slug}`
  return {
    template: template('occasion_open', [a.occasion], { link: a.slug }),
    sms: `${a.appName.slice(0, 30)}: you asked us to tell you. ${a.occasion} is open to book: ${link}`,
    subject: `${a.occasion} is open to book`,
    text: [`You asked us to tell you when ${a.occasion} opens. It's open now: pick your day and see the price at once.`, '', link, '', 'This is the only message we\'ll send you about it.', a.appName].join('\n')
  }
}
