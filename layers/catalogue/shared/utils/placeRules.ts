/**
 * Who finds places and works out roads (#1270, D467, D267): System → Planner.
 * How many look-ups a month it may cost is rule R39 (D430). Server and System
 * only: guest pages get `PlacesNow`, never these labels.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import type { PlaceProviderId } from './places'

export interface PlaceRules { [k: string]: number | string, provider: PlaceProviderId }

export const PLACE_RULES: RuleGroup<PlaceRules> = {
  key: 'places',
  title: 'Finding places and roads',
  intro: 'Who finds the place a guest types to start from, and works out the time by road. Our own list is always there: it answers when the company has no key, is slow, fails, or this month\'s look-ups (R39, System → Rules) are used up.',
  applies: 'It applies to pages opened from now on. A page already open keeps to our own list until it is loaded again.',
  appliesTo: 'Pages opened from now on look places up there. Bookings keep the travel times they were made with.',
  reviewNote: 'With a map company, what a guest types to find a place goes to it, which place they choose, and where they start from, to about a kilometre, each time Home works out the road. That is so for Near me and the map too, once the sheet has told them. The privacy notice then names it, as a new version of the notice.',
  fields: [{
    key: 'provider', kind: 'choice', label: 'Places and roads come from',
    help: 'Each company needs its key in Railway first (.env.example). What each finds in Ghana and costs: docs/code/79-places.md.',
    options: [
      { value: 'builtin', label: 'Our own list of towns and the straight line' },
      { value: 'osm', label: 'OpenStreetMap' },
      { value: 'mapbox', label: 'Mapbox' },
      { value: 'google', label: 'Google' }
    ]
  }],
  defaults: { provider: 'builtin' }
}
