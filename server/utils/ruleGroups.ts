import type { RuleGroup, RuleValues } from '../../layers/shared/shared/utils/ruleSettings'
import { WEATHER_RULES } from '../../layers/booking/shared/utils/weatherRules'
import { REMINDER_RULES } from '../../layers/booking/shared/utils/reminderRules'
import { LIVE_DAY_RULES } from '../../layers/booking/shared/utils/liveDayRules'
import { DAY_RULES, DECK_RULES, PICKUP_RULES, ROAD_RULES } from '../../layers/catalogue/shared/utils/plannerRules'
import { PLACE_RULES } from '../../layers/catalogue/shared/utils/placeRules'
import { PERCENT_RULES } from '../../layers/catalogue/shared/utils/percentRules'
import { PARTNER_SCHEDULE_RULES } from '../../layers/catalogue/shared/utils/partnerScheduleRules'
import { GROUP_RULES } from '../../layers/groups/shared/utils/groupRules'
import { MEMORY_RULES } from '../../layers/memories/shared/utils/memoryRules'
import { KEEP_RULES } from '../../layers/themes/shared/utils/keepOnPhone'
import { TRAIL_RULES } from '../../layers/trails/shared/utils/trailRules'
import { HUNT_RULES } from '../../layers/trails/shared/utils/huntRules'
import { HUNT_TICKET_RULES } from '../../layers/trails/shared/utils/huntTicketRules'
import { SPONSOR_RULES } from '../../layers/trails/shared/utils/sponsorRules'
import { AROUND_HOST_RULES, AROUND_RULES } from '../../layers/around/shared/utils/aroundRules'
import { ORGANISER_RULES } from '../../layers/organisers/shared/utils/organiserRules'
import { ORGANISER_REWARD_RULES } from '../../layers/organisers/shared/utils/organiserReward'
import { ATLAS_RULES } from '../../layers/field/shared/utils/atlasRules'
import { ATLAS_DISCOVERY_RULES } from '../../layers/field/shared/utils/atlasDiscoveryRules'
import { STARTER_RULES } from '../../layers/field/shared/utils/starterRules'
import { FIELD_REPORT_RULES } from '../../layers/field/shared/utils/fieldReportRules'
import { SCOUT_RULES } from '../../layers/field/shared/utils/scoutRules'
import { PACK_RULES } from '../../layers/field/shared/utils/packRules'
import { SCOUT_PAY_RULES } from '../../layers/field/shared/utils/scoutPayRules'
import { AGREEMENT_RULES } from '../../layers/field/shared/utils/agreementRules'
import { VERIFY_RULES } from '../../layers/field/shared/utils/verifyRules'
import { PIPELINE_RULES } from '../../layers/pipeline/shared/utils/pipelineRules'
import { SALES_DESK_RULES } from '../../layers/pipeline/shared/utils/salesDeskRules'
import { TRIP_DAY_RULES } from '../../layers/tripdays/shared/utils/tripDayRules'
import { CONTENT_QUEUE_RULES } from '../../layers/memories/shared/utils/contentQueueRules'
import { CONCIERGE_LIMIT_RULES } from '../../layers/concierge/shared/utils/conciergeRules'
import { AI_DESK_RULES } from '../../layers/concierge/shared/utils/aiDeskRules'
import { ASK_HELP_RULES } from '../../layers/manual/shared/utils/askHelpRules'
import { BOOKING_RULES } from '../../layers/booking/shared/utils/bookingRules'
import { HOST_BOOKING_RULES } from '../../layers/booking/shared/utils/hostBookingRules'
import { PARTNER_ANSWER_RULES } from '../../layers/booking/shared/utils/partnerAnswerRules'
import { CHANNEL_RULES } from '../../layers/booking/shared/utils/channels'
import { LAUNCH_TERMS_RULES, PAYSTACK_RULES } from '../../layers/booking/shared/utils/termsFeesRules'
import { IN_STAY_RULES } from '../../layers/booking/shared/utils/inStayRules'
import { PARTNER_PAYOUT_RULES } from '../../layers/booking/shared/utils/partnerPayoutRules'
import { HOST_CHARGE_RULES, HOST_PAY_RULES } from '../../layers/booking/shared/utils/hostPayRules'
import { RETENTION_RULES } from '../../layers/booking/shared/utils/retentionRules'
import { COMPANY_RULES } from '../../layers/booking/shared/utils/companyRules'
import { REFUND_RULES } from '../../layers/booking/shared/utils/refundRules'
import { REVIEW_REPLY_RULES } from '../../layers/booking/shared/utils/reviewReply'
import { RATING_RULES } from '../../layers/booking/shared/utils/ratings'
import { ACTIVITY_ALERT_RULES, ACTIVITY_KEEP_RULES } from '../../layers/activity/shared/utils/activityRules'
import { COME_BACK_RULES } from '../../layers/messaging/shared/utils/comeBackRules'
import { MESSAGE_RULES } from '../../layers/messaging/shared/utils/messageRules'
import { APPROVAL_RULES } from '../../layers/rules/server/approvals/settings'
import { PLAYBOOK_RULES } from '../../layers/rules/server/playbooks/registry'
import { CONTROL_ROOM_RULES } from '../../layers/rules/shared/utils/controlRoom'
import { CORRECTIVE_RULES } from '../../layers/rules/shared/utils/correctiveAction'
import { OPS_RULES } from '../../layers/ops/shared/utils/opsRules'
import { CHANNEL_COST_RULES } from '../../layers/rules/shared/utils/channelCostRules'

/**
 * Every group of business rules System can change (D267, #650): the address
 * `/api/admin/rules/<key>` and the page's `<AdminRuleSettings group="…">`
 * name one of these. Add a group here when its area moves to settings.
 */
export const RULE_GROUPS: Record<string, RuleGroup<RuleValues>> = Object.fromEntries(([WEATHER_RULES, REMINDER_RULES, LIVE_DAY_RULES, DAY_RULES, ROAD_RULES, PLACE_RULES, PICKUP_RULES, DECK_RULES, KEEP_RULES, GROUP_RULES, MEMORY_RULES, CONTENT_QUEUE_RULES, TRAIL_RULES, HUNT_RULES, HUNT_TICKET_RULES, SPONSOR_RULES, AROUND_RULES, AROUND_HOST_RULES, ORGANISER_RULES, ORGANISER_REWARD_RULES, SCOUT_RULES, FIELD_REPORT_RULES, PACK_RULES, VERIFY_RULES, SCOUT_PAY_RULES, AGREEMENT_RULES, ATLAS_RULES, ATLAS_DISCOVERY_RULES, STARTER_RULES, PIPELINE_RULES, SALES_DESK_RULES, TRIP_DAY_RULES, CONCIERGE_LIMIT_RULES, ASK_HELP_RULES, BOOKING_RULES, HOST_BOOKING_RULES, PARTNER_ANSWER_RULES, PARTNER_SCHEDULE_RULES, PERCENT_RULES, CHANNEL_RULES, LAUNCH_TERMS_RULES, PAYSTACK_RULES, PARTNER_PAYOUT_RULES, HOST_PAY_RULES, HOST_CHARGE_RULES, COMPANY_RULES, REFUND_RULES, RETENTION_RULES, ACTIVITY_KEEP_RULES, ACTIVITY_ALERT_RULES, MESSAGE_RULES, COME_BACK_RULES, IN_STAY_RULES, RATING_RULES, REVIEW_REPLY_RULES, PLAYBOOK_RULES, APPROVAL_RULES, CONTROL_ROOM_RULES, CORRECTIVE_RULES, CHANNEL_COST_RULES, OPS_RULES, ...Object.values(AI_DESK_RULES)] as unknown as RuleGroup<RuleValues>[]).map(g => [g.key, g]))

export function ruleGroupOf(key: string | undefined): RuleGroup<RuleValues> {
  const g = key ? RULE_GROUPS[key] : undefined
  if (!g) throw createError({ statusCode: 404, statusMessage: 'No such rules' })
  return g
}
