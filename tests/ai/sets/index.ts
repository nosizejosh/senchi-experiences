import type { AiDeskId } from '../../../layers/concierge/shared/utils/aiDesks'
import type { AiCase } from '../cases'
import { guests } from './guests'
import { help } from './help'
import { sales } from './sales'
import { supply } from './supply'
import { tripDays } from './trip-days'
import { growth } from './growth'
import { finance } from './finance'

/** Every desk's test set (#1094, D436) */
export const AI_SETS: Record<AiDeskId, AiCase[]> = { guests, help, sales, supply, 'trip-days': tripDays, growth, finance }
