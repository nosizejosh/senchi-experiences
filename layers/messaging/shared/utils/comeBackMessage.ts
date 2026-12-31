/** What a guest who agreed to offers is told about coming back (#1099, D510). Pure and unit-tested: a day and a link, never who */
import type { WhatsAppTemplate } from '../../../../server/utils/whatsapp'
import { occasionAddress } from '../../../themes/shared/utils/occasionAddress'
import { COME_BACKS, type ComeBackKey } from './comeBackRules'
import { dayWords } from './guestMessages'
import { template } from './templates'

/** The words they ticked name WhatsApp. A yes to an email isn't a yes to this (D339's rule for texts) */
export const agreedToWhatsApp = (wording: string | null) => /\bwhatsapp\b/i.test((wording ?? '').split('\n')[0]!)

export const comeBackMessage = (key: ComeBackKey, trip: { onDate: string, slug: string }): WhatsAppTemplate =>
  // A first trip leads to building a day of their own; the others to the same occasion again
  template(COME_BACKS[key].template, [dayWords(trip.onDate)], { link: key === 'quiet' ? 'plan' : occasionAddress(trip.slug) })
