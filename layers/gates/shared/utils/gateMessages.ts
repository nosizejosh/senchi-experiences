/** Asking a partner to pin their gate (#1307, D485), by WhatsApp or a text */
import { template } from '../../../messaging/shared/utils/templates'
import { brandLead, type BrandNames } from '../../../themes/shared/utils/siteBrand'
import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'

export function gateAskMessage(o: { brand: BrandNames, business: string, product: string, base: string, path: string, days: number }): { template: WhatsAppTemplate, sms: string } {
  const days = `${o.days} ${o.days === 1 ? 'day' : 'days'}`
  return {
    template: template('gate_ask', [o.business, o.product, days], { link: o.path.slice('/pin/'.length) }),
    sms: `${brandLead(o.brand)}: help guests find ${o.business}. Next time you're at your gate, open this and take its photo. It takes a minute and works for ${days}. ${o.base}${o.path}`
  }
}
