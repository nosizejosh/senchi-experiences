import { readFileSync } from 'node:fs'
import { GATE_RULES } from '../../../layers/gates/shared/utils/gateRules'
import { describe, expect, it } from 'vitest'
import { ASK_HELP_RULES } from '../../../layers/manual/shared/utils/askHelpRules'
import { checkRules, ruleValueWords, rulesDiff, rulesFrom, rulesKey, type RuleGroup } from '../../../layers/shared/shared/utils/ruleSettings'
import { WEATHER_RULES } from '../../../layers/booking/shared/utils/weatherRules'
import { REMINDER_RULES } from '../../../layers/booking/shared/utils/reminderRules'
import { LIVE_DAY_RULES } from '../../../layers/booking/shared/utils/liveDayRules'
import { RULE_GROUPS } from '../../../server/utils/ruleGroups'
import { REVIEW_REPLY_RULES } from '../../../layers/booking/shared/utils/reviewReply'
import { GROUP_RULES } from '../../../layers/groups/shared/utils/groupRules'
import { MEMORY_RULES } from '../../../layers/memories/shared/utils/memoryRules'
import { CONTENT_QUEUE_RULES } from '../../../layers/memories/shared/utils/contentQueueRules'
import { KEEP_RULES } from '../../../layers/themes/shared/utils/keepOnPhone'
import { TRAIL_RULES } from '../../../layers/trails/shared/utils/trailRules'
import { HUNT_RULES } from '../../../layers/trails/shared/utils/huntRules'
import { HUNT_TICKET_RULES } from '../../../layers/trails/shared/utils/huntTicketRules'
import { SPONSOR_RULES } from '../../../layers/trails/shared/utils/sponsorRules'
import { AROUND_HOST_RULES, AROUND_RULES } from '../../../layers/around/shared/utils/aroundRules'
import { ORGANISER_RULES } from '../../../layers/organisers/shared/utils/organiserRules'
import { FIELD_REPORT_RULES } from '../../../layers/field/shared/utils/fieldReportRules'
import { ORGANISER_REWARD_RULES } from '../../../layers/organisers/shared/utils/organiserReward'
import { SCOUT_RULES } from '../../../layers/field/shared/utils/scoutRules'
import { PACK_RULES } from '../../../layers/field/shared/utils/packRules'
import { SCOUT_PAY_RULES } from '../../../layers/field/shared/utils/scoutPayRules'
import { AGREEMENT_RULES } from '../../../layers/field/shared/utils/agreementRules'
import { VERIFY_RULES } from '../../../layers/field/shared/utils/verifyRules'
import { ATLAS_RULES } from '../../../layers/field/shared/utils/atlasRules'
import { TIP_RULES } from '../../../layers/field/shared/utils/tipRules'
import { STARTER_RULES } from '../../../layers/field/shared/utils/starterRules'
import { PIPELINE_RULES } from '../../../layers/pipeline/shared/utils/pipelineRules'
import { SALES_DESK_RULES } from '../../../layers/pipeline/shared/utils/salesDeskRules'
import { TRIP_DAY_RULES } from '../../../layers/tripdays/shared/utils/tripDayRules'
import { AI_DESK_RULES } from '../../../layers/concierge/shared/utils/aiDeskRules'
import { CONCIERGE_LIMIT_RULES } from '../../../layers/concierge/shared/utils/conciergeRules'
import { DAY_RULES, DECK_RULES, PICKUP_RULES, ROAD_RULES, layoutRulesOf } from '../../../layers/catalogue/shared/utils/plannerRules'
import { RATING_RULES } from '../../../layers/booking/shared/utils/ratings'
import { APPROVAL_RULES } from '../../../layers/rules/server/approvals/settings'
import { PLAYBOOK_RULES } from '../../../layers/rules/server/playbooks/registry'
import { DAY_DEFAULTS, ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'
import { BOOKING_RULES } from '../../../layers/booking/shared/utils/bookingRules'
import { CHANNEL_RULES } from '../../../layers/booking/shared/utils/channels'
import { HOST_BOOKING_RULES } from '../../../layers/booking/shared/utils/hostBookingRules'
import { PARTNER_ANSWER_RULES } from '../../../layers/booking/shared/utils/partnerAnswerRules'
import { PLACE_RULES } from '../../../layers/catalogue/shared/utils/placeRules'
import { PERCENT_RULES } from '../../../layers/catalogue/shared/utils/percentRules'
import { PARTNER_SCHEDULE_RULES } from '../../../layers/catalogue/shared/utils/partnerScheduleRules'
import { RETENTION_RULES } from '../../../layers/booking/shared/utils/retentionRules'
import { LAUNCH_TERMS_RULES, PAYSTACK_RULES } from '../../../layers/booking/shared/utils/termsFeesRules'
import { IN_STAY_RULES } from '../../../layers/booking/shared/utils/inStayRules'
import { ACTIVITY_ALERT_RULES, ACTIVITY_KEEP_RULES } from '../../../layers/activity/shared/utils/activityRules'
import { COME_BACK_RULES } from '../../../layers/messaging/shared/utils/comeBackRules'
import { MESSAGE_RULES } from '../../../layers/messaging/shared/utils/messageRules'
import { CONTROL_ROOM_RULES } from '../../../layers/rules/shared/utils/controlRoom'
import { CORRECTIVE_RULES } from '../../../layers/rules/shared/utils/correctiveAction'
import { ATLAS_DISCOVERY_RULES } from '../../../layers/field/shared/utils/atlasDiscoveryRules'
import { OPS_RULES } from '../../../layers/ops/shared/utils/opsRules'
import { CHANNEL_COST_RULES } from '../../../layers/rules/shared/utils/channelCostRules'
import { HOST_CHARGE_RULES, HOST_PAY_RULES } from '../../../layers/booking/shared/utils/hostPayRules'
import { PARTNER_PAYOUT_RULES } from '../../../layers/booking/shared/utils/partnerPayoutRules'
import { COMPANY_RULES } from '../../../layers/booking/shared/utils/companyRules'
import { REFUND_RULES } from '../../../layers/booking/shared/utils/refundRules'

// D267, #650: business rules as settings
const G: RuleGroup<{ [k: string]: number | string, hours: number, mode: string, cash: number }> = {
  key: 'test',
  title: 'Test rules',
  intro: '',
  fields: [
    { key: 'hours', kind: 'number', label: 'Hours', unit: 'hours', min: 1, max: 48 },
    { key: 'mode', kind: 'choice', label: 'Mode', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C', disabled: 'later' }] },
    { key: 'cash', kind: 'number', label: 'Smallest', unit: 'pesewas', min: 100, max: 10_000 }
  ],
  defaults: { hours: 24, mode: 'a', cash: 100 },
  cross: s => s.hours > 40 && s.mode === 'b' ? 'B needs 40 hours or fewer.' : null
}

describe('checkRules', () => {
  it('takes a whole set inside its bounds', () => {
    expect(checkRules(G, { hours: 1, mode: 'b', cash: 10_000 })).toEqual({ settings: { hours: 1, mode: 'b', cash: 10_000 } })
  })
  it('refuses a save with a missing field, out of bounds, not whole, an unknown or not-yet choice, or failing the cross check', () => {
    expect(checkRules(G, { hours: 1, mode: 'b' })).toEqual({ error: 'Smallest: missing. Send every setting.' })
    expect(checkRules(G, { hours: 0, mode: 'a', cash: 100 })).toEqual({ error: 'Hours: a whole number from 1 hour to 48 hours.' })
    expect(checkRules(G, { hours: 1.5, mode: 'a', cash: 100 })).toHaveProperty('error')
    expect(checkRules(G, { hours: '2', mode: 'a', cash: 100 })).toHaveProperty('error')
    expect(checkRules(G, { hours: 2, mode: 'z', cash: 100 })).toEqual({ error: 'Mode: choose one of A, B.' })
    expect(checkRules(G, { hours: 2, mode: 'c', cash: 100 })).toEqual({ error: 'Mode: "C" can\'t be chosen yet (later).' })
    expect(checkRules(G, { hours: 41, mode: 'b', cash: 100 })).toEqual({ error: 'B needs 40 hours or fewer.' })
    expect(checkRules(G, null)).toEqual({ error: 'Send every setting.' })
    expect(checkRules(G, [1])).toEqual({ error: 'Send every setting.' })
  })
  it('reads a stored value key by key, and falls back whole when it fails', () => {
    expect(rulesFrom(G, null)).toEqual(G.defaults)
    expect(rulesFrom(G, { hours: 5 })).toEqual({ ...G.defaults, hours: 5 })
    expect(rulesFrom(G, { hours: 5, cash: 1 })).toEqual(G.defaults)
  })
  it('says values and changes in words', () => {
    expect(ruleValueWords(G.fields[0]!, 1)).toBe('1 hour')
    expect(ruleValueWords(G.fields[2]!, 150)).toBe('GH₵1.50')
    expect(ruleValueWords(G.fields[1]!, 'b')).toBe('B')
    expect(rulesDiff(G, G.defaults, { ...G.defaults, hours: 6 })).toEqual([{ field: 'hours', label: 'Hours', before: '24 hours', after: '6 hours' }])
  })
})

describe('times of day, metres and steps (#660)', () => {
  const T: RuleGroup<{ [k: string]: number | string, from: number, near: number }> = {
    key: 't', title: 'T', intro: '',
    fields: [
      { key: 'from', kind: 'number', label: 'From', unit: 'time', min: 360, max: 600, step: 60 },
      { key: 'near', kind: 'number', label: 'Near', unit: 'metres', min: 100, max: 2000, step: 50 }
    ],
    defaults: { from: 480, near: 300 }
  }
  it('says a time of day as the clock, and metres', () => {
    expect(ruleValueWords(T.fields[0]!, 480)).toBe('08:00')
    expect(ruleValueWords(T.fields[0]!, 615)).toBe('10:15')
    expect(ruleValueWords(T.fields[1]!, 1500)).toBe('1,500 metres')
    expect(rulesDiff(T, T.defaults, { from: 540, near: 300 })).toEqual([{ field: 'from', label: 'From', before: '08:00', after: '09:00' }])
  })
  it('refuses a value off its steps or out of its times', () => {
    expect(checkRules(T, { from: 510, near: 300 })).toEqual({ error: 'From: on the hour.' })
    expect(checkRules(T, { from: 660, near: 300 })).toEqual({ error: 'From: a time from 06:00 to 10:00.' })
    expect(checkRules(T, { from: 540, near: 325 })).toEqual({ error: 'Near: in steps of 50 metres.' })
    expect(checkRules(T, { from: 540, near: 350 })).toEqual({ settings: { from: 540, near: 350 } })
  })
})

describe('a host\'s own rules (#658)', () => {
  it('are stored apart from the platform\'s', () => {
    expect(rulesKey(PARTNER_ANSWER_RULES)).toBe('rules.partner-answers')
    expect(rulesKey(PARTNER_ANSWER_RULES, 'org-1')).toBe('rules.partner-answers@org-1')
    expect(rulesKey(PARTNER_ANSWER_RULES, null)).toBe('rules.partner-answers')
  })
  it('say hundredths of a percent as a percent (#659)', () => {
    expect(ruleValueWords(PAYSTACK_RULES.fields[0]!, 195)).toBe('1.95%')
    expect(ruleValueWords(PAYSTACK_RULES.fields[1]!, 2_000_000)).toBe('GH₵20,000')
  })
  it('say an hour of the day as a clock', () => {
    expect(ruleValueWords(PARTNER_ANSWER_RULES.fields[0]!, 7)).toBe('07:00')
  })
})

describe('every group of rules', () => {
  it('every group is registered for System, under its own key', () => {
    expect(Object.keys(RULE_GROUPS).sort()).toEqual([WEATHER_RULES, REMINDER_RULES, LIVE_DAY_RULES, DAY_RULES, ROAD_RULES, PLACE_RULES, PICKUP_RULES, DECK_RULES, KEEP_RULES, GROUP_RULES, MEMORY_RULES, CONTENT_QUEUE_RULES, TRAIL_RULES, HUNT_RULES, HUNT_TICKET_RULES, SPONSOR_RULES, AROUND_RULES, AROUND_HOST_RULES, ORGANISER_RULES, ORGANISER_REWARD_RULES, SCOUT_RULES, FIELD_REPORT_RULES, PACK_RULES, VERIFY_RULES, SCOUT_PAY_RULES, AGREEMENT_RULES, ATLAS_RULES, TIP_RULES, ATLAS_DISCOVERY_RULES, STARTER_RULES, PIPELINE_RULES, SALES_DESK_RULES, TRIP_DAY_RULES, CONCIERGE_LIMIT_RULES, ASK_HELP_RULES, BOOKING_RULES, HOST_BOOKING_RULES, PARTNER_ANSWER_RULES, PARTNER_SCHEDULE_RULES, PERCENT_RULES, CHANNEL_RULES, LAUNCH_TERMS_RULES, PAYSTACK_RULES, PARTNER_PAYOUT_RULES, HOST_PAY_RULES, HOST_CHARGE_RULES, COMPANY_RULES, REFUND_RULES, RETENTION_RULES, ACTIVITY_KEEP_RULES, ACTIVITY_ALERT_RULES, MESSAGE_RULES, COME_BACK_RULES, IN_STAY_RULES, RATING_RULES, REVIEW_REPLY_RULES, PLAYBOOK_RULES, APPROVAL_RULES, CONTROL_ROOM_RULES, CORRECTIVE_RULES, GATE_RULES, OPS_RULES, CHANNEL_COST_RULES, ...Object.values(AI_DESK_RULES)].map(g => g.key).sort())
  })
  for (const g of [WEATHER_RULES, REMINDER_RULES, LIVE_DAY_RULES, DAY_RULES, ROAD_RULES, PLACE_RULES, PICKUP_RULES, DECK_RULES, KEEP_RULES, GROUP_RULES, MEMORY_RULES, CONTENT_QUEUE_RULES, TRAIL_RULES, HUNT_RULES, HUNT_TICKET_RULES, SPONSOR_RULES, AROUND_RULES, AROUND_HOST_RULES, ORGANISER_RULES, ORGANISER_REWARD_RULES, SCOUT_RULES, FIELD_REPORT_RULES, PACK_RULES, VERIFY_RULES, SCOUT_PAY_RULES, AGREEMENT_RULES, ATLAS_RULES, TIP_RULES, ATLAS_DISCOVERY_RULES, STARTER_RULES, PIPELINE_RULES, SALES_DESK_RULES, TRIP_DAY_RULES, CONCIERGE_LIMIT_RULES, ASK_HELP_RULES, BOOKING_RULES, HOST_BOOKING_RULES, PARTNER_ANSWER_RULES, PARTNER_SCHEDULE_RULES, PERCENT_RULES, CHANNEL_RULES, LAUNCH_TERMS_RULES, PAYSTACK_RULES, PARTNER_PAYOUT_RULES, HOST_PAY_RULES, HOST_CHARGE_RULES, COMPANY_RULES, REFUND_RULES, IN_STAY_RULES, MESSAGE_RULES, COME_BACK_RULES, RETENTION_RULES, RATING_RULES, PLAYBOOK_RULES, APPROVAL_RULES, CONTROL_ROOM_RULES, ...Object.values(AI_DESK_RULES), CORRECTIVE_RULES, GATE_RULES, CHANNEL_COST_RULES]) {
    it(`${g.key}: its defaults pass its own check, and every field has a default`, () => {
      expect(checkRules(g, g.defaults)).toEqual({ settings: g.defaults })
      expect(Object.keys(g.defaults).sort()).toEqual(g.fields.map(f => f.key).sort())
      for (const f of g.fields) if (f.kind === 'number' && f.step) expect([f.key, f.min % f.step, f.max % f.step, Number(g.defaults[f.key]) % f.step]).toEqual([f.key, 0, 0, 0])
    })
  }
})

describe('the planner\'s rules (#661, D275)', () => {
  it('keep lunch and a free day in order', () => {
    expect(checkRules(DAY_RULES, { ...DAY_DEFAULTS, lunchFrom: 840, lunchLastStart: 810 })).toEqual({ error: 'Lunch\'s last start must be after it is first served.' })
    expect(checkRules(DAY_RULES, { ...DAY_DEFAULTS, lunchFrom: 810, lunchLastStart: 810 })).toEqual({ error: 'Lunch\'s last start must be after it is first served.' })
    expect(checkRules(DAY_RULES, { ...DAY_DEFAULTS, lunchFrom: 795, lunchLastStart: 810 })).toHaveProperty('settings')
    expect(checkRules(DAY_RULES, { ...DAY_DEFAULTS, pickup: 425 })).toEqual({ error: 'A transfer from Accra picks up at: in 15-minute steps.' })
  })
  it('a booking lays out with the rules it kept; one made before reads the defaults', () => {
    // Made before the day was a setting: the 90 minutes and the 60 km/h it was shown, not today's defaults (D470)
    expect(layoutRulesOf(null)).toEqual({ rules: { ...DAY_DEFAULTS, driveMinutes: 90 }, road: { ...ROAD_DEFAULTS, roadKmh: 60 }, airportWait: 45, airportLead: 180 })
    expect(layoutRulesOf({ planner_day: { ...DAY_DEFAULTS, driveMinutes: 120 }, airport_pickup: { waitMinutes: 60 } })).toMatchObject({ rules: { driveMinutes: 120 }, airportWait: 60 })
    expect(ruleValueWords(ROAD_RULES.fields[1]!, 60)).toBe('60 km/h')
  })
})

describe('the card on the page (#703)', () => {
  it('binds what a change reaches, never the name of it as text', () => {
    const card = readFileSync('layers/shared/app/components/AdminRuleSettings.vue', 'utf8')
    expect(card.match(/:[\w-]+="[^"]*'current\.[^"]*"/g) ?? []).toEqual([])
    expect(card.match(/:description="current\.appliesTo \?\? current\.applies"/g)).toHaveLength(2)
  })
})
