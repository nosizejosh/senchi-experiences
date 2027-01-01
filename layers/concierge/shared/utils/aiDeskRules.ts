/**
 * The staff desks' settings (#1093, D267, D435): System → AI desks, one group
 * a desk (`rules.ai-desk-<desk>`), so each has its own history. The guests'
 * and Help's stay in System → Concierge (D251, D277, D278). What a desk may
 * do (its tools and their levels) is code, not a setting.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { AI_DESKS, STAFF_DESK_IDS, type AiDeskId } from './aiDesks'

export interface AiDeskRules {
  [k: string]: number | string
  switch: 'on' | 'off'
  capCedis: number
  alertPercent: number
  modelCalls: number
  maxOutputTokens: number
  timeoutSeconds: number
}

/** Every new desk starts off, with GH₵200 a month (Josh, 27 December 2026) */
export const AI_DESK_DEFAULTS: AiDeskRules = { switch: 'off', capCedis: 200, alertPercent: 80, modelCalls: 6, maxOutputTokens: 800, timeoutSeconds: 45 }

/** What a desk whose code lets it be shown photos has on its card as well (`photos` in aiDesks.ts, #1264, D488) */
export const AI_PHOTO_DEFAULTS = { photos: 'off', mostPhotos: 2, photoMegabytes: 4 }

/** A desk that starts with another cap than the rest: Sales, on what forty leads a month are likely to cost (Josh, 30 December 2026, D471) */
export const AI_DESK_CAPS: Partial<Record<AiDeskId, number>> = { sales: 50 }

const groupFor = (desk: AiDeskId): RuleGroup<AiDeskRules> => {
  const { name } = AI_DESKS[desk]
  return {
    key: `ai-desk-${desk}`,
    title: `The ${name} desk's settings`,
    noun: `the ${name} desk's settings`,
    applies: 'They apply within 15 seconds.',
    intro: `Whether the ${name} desk runs, and what it may spend a month from 82Brands profit.`,
    fields: [
      { key: 'switch', kind: 'choice', label: 'The desk is', help: 'Off, its work waits for a person as a task.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
      { key: 'capCedis', kind: 'number', label: 'Monthly cap', help: 'At the cap the desk stops until the 1st, and its work waits for a person.', unit: 'cedis', min: 0, max: 5000 },
      { key: 'alertPercent', kind: 'number', label: 'Email the attention list at', help: 'Once a month at this share of the cap, and once at the cap.', unit: 'percent', min: 10, max: 99 },
      { key: 'modelCalls', kind: 'number', label: 'Model calls for one piece of work', help: 'Tool rounds included.', unit: 'count', min: 1, max: 12 },
      { key: 'maxOutputTokens', kind: 'number', label: 'Tokens the model may write a call', help: 'The largest part of the cost.', unit: 'count', min: 100, max: 4000 },
      { key: 'timeoutSeconds', kind: 'number', label: 'Seconds before it gives up', unit: 'seconds', min: 5, max: 120 },
      // Together they stay under the 20 MB one request may be with every provider (Gemini's, the smallest), as base64
      ...(AI_DESKS[desk].photos
        ? [
            { key: 'photos', kind: 'choice' as const, label: 'It may look at photos', help: 'The AI company sees all of a photo. Phone numbers, emails and codes are taken out of words first, and can\'t be from a picture.', options: [{ value: 'off', label: 'No' }, { value: 'on', label: 'Yes' }] },
            { key: 'mostPhotos', kind: 'number' as const, label: 'Photos for one piece of work, at most', help: 'More are refused before the model is asked.', unit: 'count' as const, min: 1, max: 3, showIf: { key: 'photos', equals: 'on' } },
            { key: 'photoMegabytes', kind: 'number' as const, label: 'The largest photo', unit: 'megabytes' as const, min: 1, max: 4, showIf: { key: 'photos', equals: 'on' } }
          ]
        : [])
    ],
    defaults: { ...AI_DESK_DEFAULTS, capCedis: AI_DESK_CAPS[desk] ?? AI_DESK_DEFAULTS.capCedis, ...(AI_DESKS[desk].photos ? AI_PHOTO_DEFAULTS : {}) }
  }
}

export const AI_DESK_RULES = Object.fromEntries(STAFF_DESK_IDS.map(d => [d, groupFor(d)])) as Partial<Record<AiDeskId, RuleGroup<AiDeskRules>>>
/** The photos a desk's settings allow; undefined when it may look at none */
export const photoLimits = (r: AiDeskRules) => r.photos === 'on' ? { most: Number(r.mostPhotos), megabytes: Number(r.photoMegabytes) } : undefined
/** The desk a settings group belongs to, or null */
export const deskOfRules = (key: string): AiDeskId | null => STAFF_DESK_IDS.find(d => AI_DESK_RULES[d]!.key === key) ?? null
