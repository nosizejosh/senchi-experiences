import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import type { SiteBrand } from '../../../themes/shared/utils/siteBrand'
import { template } from '../../../messaging/shared/utils/templates'

/**
 * The two messages People around sends (#982, D410): someone asked for a seat
 * at your table, and someone said yes to you. They name nobody, no place and
 * no time, since a phone's screen can be read by whoever is beside it.
 */
export type AroundNews = 'around_ask' | 'around_yes'
export const NEWS: Record<AroundNews, { subject: string, what: string, do: string }> = {
  around_ask: { subject: 'Someone would like a seat at your table', what: 'someone would like a seat at your table', do: 'Say yes, or not this time.' },
  around_yes: { subject: 'You have a seat at a table', what: 'you have a yes to a seat you asked for', do: 'See what it is, when and where to meet.' }
}
/** `path` is the page's address after /around/: the booking's code and its signed link */
export function aroundNews(kind: AroundNews, o: { brand: SiteBrand, base: string, path: string }): { subject: string, text: string, sms: string, template: WhatsAppTemplate } {
  const w = NEWS[kind]
  const link = `${o.base}/around/${o.path}`
  return {
    subject: w.subject,
    text: `${w.subject}, in People around on your trip.\n\n${w.do}\n${link}\n\nYou turned People around on for this trip. You can turn it off on the same page.`,
    sms: `${o.brand.short}: ${w.what}. ${w.do} ${link}`,
    template: template('around_news', [w.what, w.do], { link: o.path })
  }
}
