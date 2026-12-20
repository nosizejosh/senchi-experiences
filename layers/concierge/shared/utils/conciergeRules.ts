/**
 * The concierge's limits as settings (#665, D267, D274): System → Concierge,
 * beside its monthly cap (D251). Each defaults to the value it was built
 * with (`CONCIERGE_LIMITS`, which the blind model test still runs on).
 * Messages a minute from one address stays fixed (abuse); how long a
 * conversation is kept goes with the retention batch (#664).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { CONCIERGE_LIMITS } from './concierge'

export interface ConciergeLimitRules {
  [k: string]: number | string
  turnsPerConversation: number
  conversationsPerDevice: number
  conversationsPerAddress: number
  modelCallsPerTurn: number
  messageChars: number
  replyChars: number
  maxOutputTokens: number
  timeoutSeconds: number
  /** The most days one availability look covers */
  availabilityDays: number
}

const L = CONCIERGE_LIMITS
export const CONCIERGE_LIMIT_RULES: RuleGroup<ConciergeLimitRules> = {
  key: 'concierge_limits',
  title: 'The concierge\'s limits',
  applies: 'They apply from the next guest message.',
  intro: 'How much one guest can ask of the AI concierge, and how much each answer may cost (D237, D251). They keep the monthly cap from being spent by a few people. A change applies from the next message.',
  fields: [
    { key: 'turnsPerConversation', kind: 'number', label: 'Messages in one conversation', help: 'Then the guest is told to shape the plan themselves.', unit: 'count', min: 5, max: 50 },
    { key: 'conversationsPerDevice', kind: 'number', label: 'New conversations a phone may start a day', help: 'The privacy notice quotes this number.', unit: 'count', min: 1, max: 20 },
    { key: 'conversationsPerAddress', kind: 'number', label: 'New conversations from one address a day', help: 'Generous: many phones share an address on mobile data.', unit: 'count', min: 5, max: 200 },
    { key: 'modelCallsPerTurn', kind: 'number', label: 'Model calls for one guest message', help: 'Tool rounds included.', unit: 'count', min: 2, max: 10 },
    { key: 'messageChars', kind: 'number', label: 'Characters in one guest message', help: 'A longer one is shortened to this before it is sent.', unit: 'count', min: 100, max: 2000 },
    { key: 'replyChars', kind: 'number', label: 'Characters kept of one reply', unit: 'count', min: 300, max: 4000 },
    { key: 'maxOutputTokens', kind: 'number', label: 'Tokens the model may write a call', help: 'The largest part of a reply\'s cost.', unit: 'count', min: 100, max: 2000 },
    { key: 'timeoutSeconds', kind: 'number', label: 'Seconds before the planner answers instead', help: 'At most 20: the guest\'s phone waits 25 seconds.', unit: 'seconds', min: 5, max: 20 },
    { key: 'availabilityDays', kind: 'number', label: 'Days one availability look may cover', help: 'At most 14, as the public API.', unit: 'days', min: 1, max: 14 }
  ],
  // A reply cut mid-sentence helps nobody: keep room for what the model may write (a token is about 4 characters)
  cross: s => s.replyChars < 2 * s.maxOutputTokens ? 'Characters kept of one reply must be at least twice the tokens the model may write a call.' : null,
  defaults: {
    turnsPerConversation: L.turnsPerConversation,
    conversationsPerDevice: L.conversationsPerDevice,
    conversationsPerAddress: L.conversationsPerAddress,
    modelCallsPerTurn: L.modelCallsPerTurn,
    messageChars: L.messageChars,
    replyChars: L.replyChars,
    maxOutputTokens: L.maxOutputTokens,
    timeoutSeconds: L.timeoutSeconds,
    availabilityDays: L.availabilityDays
  }
}
