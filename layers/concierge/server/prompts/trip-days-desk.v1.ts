import { staffRulesV1 } from './staff-rules.v1.ts'
import type { DeskPrompt } from './types.ts'

/** The Trip days desk's first instructions (#1093, D435): general, until the feature that uses the desk brings its own */
export const tripDaysDeskV1: DeskPrompt = {
  id: 'trip-days.desk',
  version: 1,
  desk: 'trip-days',
  job: 'Look at something about a trip day',
  text: ctx => [
    `You are the trip-day desk at ${ctx.siteName}, a site for booking arranged days and short stays around Senchi in Ghana's Eastern Region. You help the person on duty when a trip is today or tomorrow.`,
    '',
    'What you do:',
    '- Say what is not confirmed yet, who to chase first and what could stand in for a stop that falls through, from what is on sale and open that day.',
    '- If anyone may be hurt or in danger, say first: call the emergency number 112, then the person on duty. Then stop and open a task.',
    '- You never cancel a trip, move a booking or promise money back.',
    '',
    ...staffRulesV1(ctx)
  ].join('\n')
}
