/**
 * The treasure trail's rules as settings (#128, #129, D267, D306): System →
 * Planner. The phone gets them with the trail. That the camera stays off near
 * water, on a boat and while walking is fixed (D306): only the distance and
 * the speed can change, inside bounds that keep the rule real.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import type { TrailMode, TrailRulesForPhone } from './trail'

export interface TrailRules {
  [k: string]: number | string
  foundMetres: number
  boatMetres: number
  seeMetres: number
  waterMetres: number
  walkKmh: number
  clipSeconds: number
  maxTreasures: number
}

export const TRAIL_RULES: RuleGroup<TrailRules> = {
  key: 'trails',
  title: 'Treasure trails',
  intro: 'How a trail behaves on a guest\'s phone. The camera never opens on a boat trip or near water, and the view closes while walking; these set how near and how fast.',
  appliesTo: 'Phones follow them the next time they open a trail with a signal; a trail already kept for the walk keeps its own.',
  fields: [
    { key: 'foundMetres', kind: 'number', label: 'A treasure opens within', help: 'Phones are often 10 to 20 metres out under trees.', unit: 'metres', min: 10, max: 100 },
    { key: 'boatMetres', kind: 'number', label: 'On a boat trip, a treasure opens within', help: 'The boat passes what it is about from out on the water.', unit: 'metres', min: 50, max: 2000 },
    { key: 'seeMetres', kind: 'number', label: 'Treasures show from', help: 'On a boat trip, at least twice as far as they open.', unit: 'metres', min: 50, max: 2000 },
    { key: 'waterMetres', kind: 'number', label: 'The camera closes near water within', help: 'Measured from each treasure marked By the water.', unit: 'metres', min: 20, max: 200 },
    { key: 'walkKmh', kind: 'number', label: 'Walking faster than this closes the view', unit: 'kmh', min: 1, max: 4 },
    { key: 'clipSeconds', kind: 'number', label: 'A shared clip\'s length', help: 'On a trail, and in a hunt.', unit: 'seconds', min: 10, max: 30 },
    { key: 'maxTreasures', kind: 'number', label: 'Treasures on one trail', unit: 'count', min: 3, max: 30 }
  ],
  defaults: { foundMetres: 25, boatMetres: 300, seeMetres: 400, waterMetres: 30, walkKmh: 2, clipSeconds: 20, maxTreasures: 12 }
}
/** A boat passes a landmark hundreds of metres off, so its treasures open and show from further */
export const phoneRules = (r: TrailRules, mode: TrailMode): TrailRulesForPhone => ({ found: mode === 'boat' ? r.boatMetres : r.foundMetres, see: mode === 'boat' ? Math.max(r.seeMetres, r.boatMetres * 2) : r.seeMetres, water: r.waterMetres, walkKmh: r.walkKmh, clipSeconds: r.clipSeconds })
