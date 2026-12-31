/**
 * The content queue's settings (#1101, D267, D512, D513): System → Content
 * queue, `rules.content-queue`. The Growth desk's own switch, cap and model
 * limits are the gateway's (System → AI desks). What isn't a setting, because
 * it keeps a promise to a guest: only a photo its owner allowed, never one
 * marked Not in our story or from a quiet occasion, and never without a yes.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface ContentQueueRules {
  [k: string]: number | string
  switch: 'on' | 'off'
  /** Days after a trip's last day before its photos can enter */
  afterDays: number
  /** Photos of one trip in the queue at most */
  tripPhotos: number
  /** How long after a partner joined it still counts as new */
  newPartnerDays: number
  captionWords: number
  cardWords: number
  guideWords: number
  kitWords: number
}

export const CONTENT_QUEUE_RULES: RuleGroup<ContentQueueRules> = {
  key: 'content-queue',
  title: 'The content queue\'s settings',
  intro: 'Whether guests can allow a photo and the team can use one, and how long the words may be. The Growth desk\'s own switch and monthly cap are in System → AI desks.',
  noun: 'the content queue\'s settings',
  applies: 'Applies from now on. Off, guests aren\'t asked, nothing is drafted or approved, and nothing can be downloaded; a guest can still take a photo back.',
  appliesTo: 'They apply from now on.',
  fields: [
    { key: 'switch', kind: 'choice', label: 'The content queue is', help: 'Read the album part of the privacy notice with your lawyer before you turn it on for guests.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'afterDays', kind: 'number', label: 'A trip\'s photos can enter after', help: 'Counted from the trip\'s last day.', unit: 'days', min: 1, max: 30 },
    { key: 'tripPhotos', kind: 'number', label: 'Photos of one trip in the queue, at most', unit: 'count', min: 1, max: 30 },
    { key: 'newPartnerDays', kind: 'number', label: 'A partner is offered a launch kit for', help: 'Counted from the day they became a partner.', unit: 'days', min: 7, max: 365 },
    { key: 'captionWords', kind: 'number', label: 'Words in a caption, at most', unit: 'count', min: 15, max: 150 },
    { key: 'cardWords', kind: 'number', label: 'Words on a WhatsApp card, at most', help: 'Its title is at most eight more.', unit: 'count', min: 10, max: 80 },
    { key: 'guideWords', kind: 'number', label: 'Words in a guide paragraph, at most', unit: 'count', min: 40, max: 250 },
    { key: 'kitWords', kind: 'number', label: 'Words in a launch kit\'s message, at most', unit: 'count', min: 20, max: 150 }
  ],
  defaults: { switch: 'off', afterDays: 1, tripPhotos: 10, newPartnerDays: 90, captionWords: 50, cardWords: 30, guideWords: 110, kitWords: 70 }
}
