/** What someone who asked to hear about an occasion is told when it opens (#715, D339). Pure and unit-tested */
import { occasionAddress } from '../../../themes/shared/utils/occasionAddress'
import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import { template } from './templates'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff } from '../../../themes/shared/utils/siteBrand'

/** The words someone ticked name texts: a yes to WhatsApp isn't a yes to those (D339) */
export const agreedToTexts = (wording: string | null) => /\b(texts?|sms)\b/i.test((wording ?? '').split('\n')[0]!)

export function openingMessage(a: { occasion: string, slug: string, base: string, brand: BrandNames }): { template: WhatsAppTemplate, sms: string, subject: string, text: string } {
  const link = `${a.base}/${occasionAddress(a.slug)}`
  return {
    template: template('occasion_open', [a.occasion], { link: occasionAddress(a.slug) }),
    sms: `${brandLead(a.brand)}: you asked us to tell you. ${a.occasion} is open to book: ${link}`,
    subject: `${a.occasion} is open to book`,
    text: [`You asked us to tell you when ${a.occasion} opens. It's open now: pick your day and see the price at once.`, '', link, '', 'This is the only message we\'ll send you about it.', brandSignOff(a.brand, a.slug)].join('\n')
  }
}
