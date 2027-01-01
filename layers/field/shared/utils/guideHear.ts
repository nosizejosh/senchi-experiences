/**
 * What somebody is after, heard by our own lists (#1128, D514): "fishing with
 * the boys on Saturday" is fishing. It runs on the phone and the words go
 * nowhere. Apart from guide.ts, so a page doesn't download the lists until
 * the sheet that asks is opened; the server reads each place by the same ones.
 */
import { topicsIn, wantedIn, WISH_TOPICS } from './atlasDiscovery'

/** Words for a kind that no topic has */
const KIND_SAYS: Array<[string, RegExp]> = [
  ['water', /\b(?:boats?|river|lake|water|cruise)\b/i], ['craft', /\b(?:make (?:something|my own|our own|things)|making|crafts?|handmade|workshop)\b/i], ['food', /\b(?:eat|eating|food|lunch|dinner|breakfast|restaurant|drinks?)\b/i], ['farm', /\b(?:farms?|farming|animals)\b/i],
  ['culture', /\b(?:culture|history|stories|shrine|customs?|tradition(?:s|al)?)\b/i], ['nature', /\b(?:quiet|nature|walk|view|peaceful|relax(?:ing)?|birds)\b/i], ['nightlife', /\b(?:night out|nightlife|party(?! of)|club|bar|music|evening out)\b/i], ['play', /\b(?:play|games?|kids|children|active|adventure)\b/i], ['stay', /\b(?:stay|sleep|hotel|guest house|overnight|room)\b/i]
]
export interface GuideHeard { /** A thing on our list, by its name there: "live music" */ what: string | null, kind: string | null }
/** What they are after, by our own lists; null when none of it is on them */
export function hearGuide(text: string): GuideHeard | null {
  const what = topicsIn(text.slice(0, 300))[0] ?? null
  const asks = wantedIn(text.slice(0, 300))
  const kind = what ? WISH_TOPICS.find(t => t.topic === what)?.kind ?? null : KIND_SAYS.find(([, says]) => asks.some(p => says.test(p)))?.[0] ?? null
  return what || kind ? { what, kind } : null
}
/** Everything that can be asked for by name */
export const GUIDE_ASKS = WISH_TOPICS.map(t => t.topic)
/** What a place's own words answer: its title or its sentence says fishing */
export const topicsOf = (place: { title: string, lead: string }) => WISH_TOPICS.filter(t => t.says.test(place.title) || t.says.test(place.lead)).map(t => t.topic)
