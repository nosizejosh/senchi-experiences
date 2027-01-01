import { ACTIVITY_ALERT_RULES, ACTIVITY_KEEP_RULES } from '../../layers/activity/shared/utils/activityRules'
import { AROUND_HOST_RULES, AROUND_RULES } from '../../layers/around/shared/utils/aroundRules'
import { BOOKING_RULES } from '../../layers/booking/shared/utils/bookingRules'
import { CHANNEL_RULES } from '../../layers/booking/shared/utils/channels'
import { COMPANY_RULES } from '../../layers/booking/shared/utils/companyRules'
import { HOST_BOOKING_RULES } from '../../layers/booking/shared/utils/hostBookingRules'
import { HOST_CHARGE_RULES, HOST_PAY_RULES } from '../../layers/booking/shared/utils/hostPayRules'
import { IN_STAY_RULES } from '../../layers/booking/shared/utils/inStayRules'
import { LIVE_DAY_RULES } from '../../layers/booking/shared/utils/liveDayRules'
import { PARTNER_ANSWER_RULES } from '../../layers/booking/shared/utils/partnerAnswerRules'
import { PARTNER_PAYOUT_RULES } from '../../layers/booking/shared/utils/partnerPayoutRules'
import { RATING_RULES } from '../../layers/booking/shared/utils/ratings'
import { REFUND_RULES } from '../../layers/booking/shared/utils/refundRules'
import { REMINDER_RULES } from '../../layers/booking/shared/utils/reminderRules'
import { RETENTION_RULES } from '../../layers/booking/shared/utils/retentionRules'
import { REVIEW_REPLY_RULES } from '../../layers/booking/shared/utils/reviewReply'
import { LAUNCH_TERMS_RULES, PAYSTACK_RULES } from '../../layers/booking/shared/utils/termsFeesRules'
import { WEATHER_RULES } from '../../layers/booking/shared/utils/weatherRules'
import { FLEET_RULES } from '../../layers/catalogue/shared/utils/fleetRules'
import { PAPER_COPY_RULES } from '../../layers/catalogue/shared/utils/paperCopyRules'
import { PARTNER_SCHEDULE_RULES } from '../../layers/catalogue/shared/utils/partnerScheduleRules'
import { PERCENT_RULES } from '../../layers/catalogue/shared/utils/percentRules'
import { PLACE_RULES } from '../../layers/catalogue/shared/utils/placeRules'
import { DAY_RULES, DECK_RULES, PICKUP_RULES, ROAD_RULES } from '../../layers/catalogue/shared/utils/plannerRules'
import { RIDE_RULES } from '../../layers/catalogue/shared/utils/ridePriceRules'
import { AI_DESK_RULES } from '../../layers/concierge/shared/utils/aiDeskRules'
import { CONCIERGE_LIMIT_RULES } from '../../layers/concierge/shared/utils/conciergeRules'
import { AGREEMENT_RULES } from '../../layers/field/shared/utils/agreementRules'
import { ATLAS_DISCOVERY_RULES } from '../../layers/field/shared/utils/atlasDiscoveryRules'
import { ATLAS_RULES } from '../../layers/field/shared/utils/atlasRules'
import { FIELD_REPORT_RULES } from '../../layers/field/shared/utils/fieldReportRules'
import { GUIDE_RULES } from '../../layers/field/shared/utils/guideRules'
import { PACK_RULES } from '../../layers/field/shared/utils/packRules'
import { SCOUT_PAY_RULES } from '../../layers/field/shared/utils/scoutPayRules'
import { SCOUT_RULES } from '../../layers/field/shared/utils/scoutRules'
import { STARTER_RULES } from '../../layers/field/shared/utils/starterRules'
import { TIP_RULES } from '../../layers/field/shared/utils/tipRules'
import { VERIFY_RULES } from '../../layers/field/shared/utils/verifyRules'
import { GATE_RULES } from '../../layers/gates/shared/utils/gateRules'
import { GROUP_RULES } from '../../layers/groups/shared/utils/groupRules'
import { ASK_HELP_RULES } from '../../layers/manual/shared/utils/askHelpRules'
import { CONTENT_QUEUE_RULES } from '../../layers/memories/shared/utils/contentQueueRules'
import { MEMORY_RULES } from '../../layers/memories/shared/utils/memoryRules'
import { COME_BACK_RULES } from '../../layers/messaging/shared/utils/comeBackRules'
import { MESSAGE_RULES } from '../../layers/messaging/shared/utils/messageRules'
import { OPS_RULES } from '../../layers/ops/shared/utils/opsRules'
import { ORGANISER_REWARD_RULES } from '../../layers/organisers/shared/utils/organiserReward'
import { ORGANISER_RULES } from '../../layers/organisers/shared/utils/organiserRules'
import { PIPELINE_RULES } from '../../layers/pipeline/shared/utils/pipelineRules'
import { SALES_DESK_RULES } from '../../layers/pipeline/shared/utils/salesDeskRules'
import { APPROVAL_RULES } from '../../layers/rules/server/approvals/settings'
import { PLAYBOOK_RULES } from '../../layers/rules/server/playbooks/registry'
import { CHANNEL_COST_RULES } from '../../layers/rules/shared/utils/channelCostRules'
import { CONTROL_ROOM_RULES } from '../../layers/rules/shared/utils/controlRoom'
import { CORRECTIVE_RULES } from '../../layers/rules/shared/utils/correctiveAction'
import type { RuleGroup, RuleValues } from '../../layers/shared/shared/utils/ruleSettings'
import { KEEP_RULES } from '../../layers/themes/shared/utils/keepOnPhone'
import { HUNT_RULES } from '../../layers/trails/shared/utils/huntRules'
import { HUNT_TICKET_RULES } from '../../layers/trails/shared/utils/huntTicketRules'
import { SPONSOR_RULES } from '../../layers/trails/shared/utils/sponsorRules'
import { TRAIL_RULES } from '../../layers/trails/shared/utils/trailRules'
import { TRIP_DAY_RULES } from '../../layers/tripdays/shared/utils/tripDayRules'

/** One a line, in order (#1290): two chats that each add one then merge by themselves */
const GROUPS = [
  ACTIVITY_ALERT_RULES,
  ACTIVITY_KEEP_RULES,
  AGREEMENT_RULES,
  APPROVAL_RULES,
  AROUND_HOST_RULES,
  AROUND_RULES,
  ASK_HELP_RULES,
  ATLAS_DISCOVERY_RULES,
  ATLAS_RULES,
  BOOKING_RULES,
  CHANNEL_COST_RULES,
  CHANNEL_RULES,
  COME_BACK_RULES,
  COMPANY_RULES,
  CONCIERGE_LIMIT_RULES,
  CONTENT_QUEUE_RULES,
  CONTROL_ROOM_RULES,
  CORRECTIVE_RULES,
  DAY_RULES,
  DECK_RULES,
  FIELD_REPORT_RULES,
  FLEET_RULES,
  GATE_RULES,
  GROUP_RULES,
  GUIDE_RULES,
  HOST_BOOKING_RULES,
  HOST_CHARGE_RULES,
  HOST_PAY_RULES,
  HUNT_RULES,
  HUNT_TICKET_RULES,
  IN_STAY_RULES,
  KEEP_RULES,
  LAUNCH_TERMS_RULES,
  LIVE_DAY_RULES,
  MEMORY_RULES,
  MESSAGE_RULES,
  OPS_RULES,
  ORGANISER_REWARD_RULES,
  ORGANISER_RULES,
  ...Object.values(AI_DESK_RULES),
  PACK_RULES,
  PAPER_COPY_RULES,
  PARTNER_ANSWER_RULES,
  PARTNER_PAYOUT_RULES,
  PARTNER_SCHEDULE_RULES,
  PAYSTACK_RULES,
  PERCENT_RULES,
  PICKUP_RULES,
  PIPELINE_RULES,
  PLACE_RULES,
  PLAYBOOK_RULES,
  RATING_RULES,
  REFUND_RULES,
  REMINDER_RULES,
  RETENTION_RULES,
  REVIEW_REPLY_RULES,
  RIDE_RULES,
  ROAD_RULES,
  SALES_DESK_RULES,
  SCOUT_PAY_RULES,
  SCOUT_RULES,
  SPONSOR_RULES,
  STARTER_RULES,
  TIP_RULES,
  TRAIL_RULES,
  TRIP_DAY_RULES,
  VERIFY_RULES,
  WEATHER_RULES,
]

/**
 * Every group of business rules System can change (D267, #650): the address
 * `/api/admin/rules/<key>` and the page's `<AdminRuleSettings group="…">`
 * name one of these. Add a group here when its area moves to settings.
 */
export const RULE_GROUPS: Record<string, RuleGroup<RuleValues>> = Object.fromEntries((GROUPS as unknown as RuleGroup<RuleValues>[]).map(g => [g.key, g]))

export function ruleGroupOf(key: string | undefined): RuleGroup<RuleValues> {
  const g = key ? RULE_GROUPS[key] : undefined
  if (!g) throw createError({ statusCode: 404, statusMessage: 'No such rules' })
  return g
}
