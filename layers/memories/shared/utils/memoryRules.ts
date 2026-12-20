/**
 * An album's limits as settings (#662, D267, D273): System → Groups and
 * split payment. Server and System only; the album's page gets the numbers
 * from the album (`memoryLimits.ts`).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { MEMORY_DEFAULTS, type MemoryRules } from './memoryLimits'

export const MEMORY_RULES: RuleGroup<MemoryRules> = {
  key: 'memories',
  title: 'Memories',
  intro: 'What a group\'s album takes (D209). Photos and clips cost storage until the album ends. An album keeps the limits it was made under (its first photo); new albums follow these.',
  fields: [
    { key: 'memberMaxItems', kind: 'number', label: 'Photos and clips one person may add', unit: 'count', min: 10, max: 500 },
    { key: 'groupMaxItems', kind: 'number', label: 'Photos and clips an album holds', help: 'The photographer\'s set is on its own shelf, not counted here.', unit: 'count', min: 50, max: 2000 },
    { key: 'partnerMaxItems', kind: 'number', label: 'A photographer\'s set holds', unit: 'count', min: 20, max: 1000 },
    { key: 'clipMaxSeconds', kind: 'number', label: 'A clip\'s length', unit: 'seconds', min: 10, max: 120 },
    { key: 'photoMaxMb', kind: 'number', label: 'A photo as sent', help: 'Phones make photos smaller before sending.', unit: 'megabytes', min: 2, max: 25 },
    { key: 'clipMaxMb', kind: 'number', label: 'A clip as sent', help: 'At most 50 MB: the file store takes no more in one upload.', unit: 'megabytes', min: 10, max: 50 },
    { key: 'inviteDays', kind: 'number', label: 'The guest of honour\'s invite works for', help: 'Never past the album\'s last day.', unit: 'days', min: 1, max: 30 }
  ],
  defaults: MEMORY_DEFAULTS
}
