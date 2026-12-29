import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import type { SiteBrand } from '../../../themes/shared/utils/siteBrand'
import { template } from '../../../messaging/shared/utils/templates'

/**
 * What a shared plan on Ask to join sends (#1130, D428): to its organisers
 * when people ask, and to whoever asked when they are answered. They name
 * nobody, and never the occasion on a surprise: a phone's screen can be read by
 * whoever is beside it (D410).
 */
export type PlanNews = 'plan_asked' | 'plan_let_in' | 'plan_not_this_time' | 'plan_opened'

/** `date` is the trip's first day, or null on a surprise, which gives nothing away (D180); `people` how many are waiting */
export function planNews(kind: PlanNews, o: { brand: SiteBrand, base: string, code: string, date: string | null, people: number }): { sms: string, template: WhatsAppTemplate } {
  const on = o.date ? ` on ${new Date(`${o.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' })}` : ''
  const [what, next] = {
    plan_asked: [o.people === 1 ? `someone asks to join your trip${on}` : `${o.people} people ask to join your trip${on}`, 'Let them in, or say not this time.'],
    plan_let_in: [`you're in, for the trip${on}`, 'See the plan and who is coming.'],
    plan_not_this_time: [`the organisers can't add you to the trip${on} this time`, 'You can plan a day of your own.'],
    plan_opened: [`the trip${on} is open to anyone with the link now`, 'Join it on the plan\'s page.']
  }[kind] as [string, string]
  const path = `${o.code}`
  return { sms: `${o.brand.short}: ${what}. ${next} ${o.base}/g/${path}`, template: template('plan_news', [what, next], { link: path }) }
}
