import { guestsPlannerV1 } from './guests-planner.v1.ts'
import { guestsWhatsAppV1 } from './guests-whatsapp.v1.ts'
import { helpAskV1 } from './help-ask.v1.ts'
import { salesDeskV1 } from './sales-desk.v1.ts'
import { salesReadV1 } from './sales-read.v1.ts'
import { salesWriteV1 } from './sales-write.v1.ts'
import { salesQuoteV1 } from './sales-quote.v1.ts'
import { supplyDeskV1 } from './supply-desk.v1.ts'
import { supplyListingV1 } from './supply-listing.v1.ts'
import { tripDaysDeskV1 } from './trip-days-desk.v1.ts'
import { growthDeskV1 } from './growth-desk.v1.ts'
import { financeDeskV1 } from './finance-desk.v1.ts'

/**
 * The instructions in force (#1093, D435), one version of each. To change one,
 * add a file with the next number and name it here; the old file stays.
 */
export const DESK_PROMPTS = {
  'guests.planner': guestsPlannerV1,
  'guests.whatsapp': guestsWhatsAppV1,
  'help.ask': helpAskV1,
  'sales.desk': salesDeskV1,
  'sales.read': salesReadV1,
  'sales.write': salesWriteV1,
  'sales.quote': salesQuoteV1,
  'supply.desk': supplyDeskV1,
  'supply.listing': supplyListingV1,
  'trip-days.desk': tripDaysDeskV1,
  'growth.desk': growthDeskV1,
  'finance.desk': financeDeskV1
} as const
export type DeskPromptId = keyof typeof DESK_PROMPTS
