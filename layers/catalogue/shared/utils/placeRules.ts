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
  applies: 'It applies to the next place typed, within a minute on pages already open.',
  appliesTo: 'The next place a guest types is looked up there. Bookings keep the travel times they were made with.',
  reviewNote: 'With a map company, what a guest types to find a place goes to it, and so does the place they choose, to about a kilometre. The privacy notice then names it. Where Near me or the map puts them stays on their phone.',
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
