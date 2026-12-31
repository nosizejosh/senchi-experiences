import { pinWords, parsePin } from '../../shared/utils/scouts'
import { parseCedis, type PackBasis } from '../../shared/utils/packs'
import type { AtlasChange, AtlasConsent, AtlasFacts, AtlasPaper, AtlasPhotoRights, AtlasTried } from '../../shared/utils/atlas'

/** An entry's boxes as they are typed (#1109). A select can't hold nothing, so 'none' stands for it */
export interface AtlasDraft {
  name: string, category: string, about: string, sourceNote: string, pin: string, areaId: string
  consentWho: string, consent: AtlasConsent, consentOn: string, notForSale: boolean, notSold: string, notPhotographed: string, photoRights: AtlasPhotoRights, photoRightsNote: string
  rates: Array<{ label: string, cedis: string, basis: PackBasis }>, rateInWriting: boolean, days: number[], places: string, meeting: string, meetingNote: string, months: number[], seasonNote: string, accessNote: string
  papers: Array<{ kind: AtlasPaper['kind'], until: string }>, verifiedOn: string, triedOn: string, triedResult: AtlasTried | 'none', triedNote: string, productId: string
}
type Shown = Omit<AtlasFacts, 'contactName' | 'contactPhone'>

export const atlasDraft = (f: Shown): AtlasDraft => ({
  name: f.name, category: f.category, about: f.about ?? '', sourceNote: f.sourceNote ?? '', pin: f.pin ? pinWords(f.pin) : '', areaId: f.areaId ?? 'none',
  consentWho: f.consentWho ?? '', consent: f.consent, consentOn: f.consentOn ?? '', notForSale: f.notForSale, notSold: f.notSold ?? '', notPhotographed: f.notPhotographed ?? '', photoRights: f.photoRights, photoRightsNote: f.photoRightsNote ?? '',
  rates: f.rates.map(r => ({ label: r.label, cedis: String(r.pesewas / 100), basis: r.basis })), rateInWriting: f.rateInWriting, days: [...f.days], places: f.places ? String(f.places) : '', meeting: f.meeting ? pinWords(f.meeting) : '', meetingNote: f.meetingNote ?? '', months: [...f.months], seasonNote: f.seasonNote ?? '', accessNote: f.accessNote ?? '',
  papers: f.papers.map(p => ({ kind: p.kind, until: p.until ?? '' })), verifiedOn: f.verifiedOn ?? '', triedOn: f.triedOn ?? '', triedResult: f.triedResult ?? 'none', triedNote: f.triedNote ?? '', productId: f.product?.id ?? 'none'
})

const PLAIN = ['name', 'about', 'sourceNote', 'consentWho', 'notSold', 'notPhotographed', 'photoRightsNote', 'meetingNote', 'seasonNote', 'accessNote', 'triedNote', 'consentOn'] as const
/** Apart from what it is copied from. Not structuredClone: a list kept while the page reloaded is one of Vue's, which it refuses */
export const copyDraft = (d: AtlasDraft) => JSON.parse(JSON.stringify(d)) as AtlasDraft
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const draftChanged = (d: AtlasDraft, was: AtlasDraft) => (Object.keys(d) as Array<keyof AtlasDraft>).filter(k => !same(d[k], was[k]))

/** Only the boxes that were changed, as the server takes them; or what to put right first */
export function atlasBody(d: AtlasDraft, was: AtlasDraft): { body: AtlasChange } | { problem: string } {
  const changed = new Set(draftChanged(d, was))
  const body: AtlasChange = {}
  for (const k of PLAIN) if (changed.has(k)) body[k] = d[k].trim() || null
  for (const k of ['category', 'consent', 'notForSale', 'photoRights', 'rateInWriting', 'days', 'months'] as const) if (changed.has(k)) Object.assign(body, { [k]: d[k] })
  for (const k of ['areaId', 'productId'] as const) if (changed.has(k)) body[k] = d[k] === 'none' ? null : d[k]
  for (const [k, lat, lng] of [['pin', 'lat', 'lng'], ['meeting', 'meetingLat', 'meetingLng']] as const) {
    if (!changed.has(k)) continue
    const at = parsePin(d[k])
    if (d[k].trim() && !at) return { problem: 'Paste a pin as two numbers, like 6.20361, 0.08912.' }
    Object.assign(body, { [lat]: at?.lat ?? null, [lng]: at?.lng ?? null })
  }
  // The pin gone, the area it was in is shown to choose: what is shown is what is sent
  if (changed.has('pin') && !d.pin.trim()) body.areaId = d.areaId === 'none' ? null : d.areaId
  if (changed.has('rates')) {
    const used = d.rates.filter(r => r.label.trim() || r.cedis.trim())
    const bad = used.find(r => parseCedis(r.cedis) == null)
    if (bad) return { problem: `Write the price for ${bad.label.trim() || 'each line'} as a number, like 150 or 150.50.` }
    body.rates = used.map(r => ({ label: r.label, pesewas: parseCedis(r.cedis)!, basis: r.basis }))
  }
  if (changed.has('places')) {
    if (d.places.trim() && !/^\d+$/.test(d.places.trim())) return { problem: 'Write how many they take as a whole number.' }
    body.places = d.places.trim() ? Number(d.places) : null
  }
  if (changed.has('papers')) body.papers = d.papers.map(p => ({ kind: p.kind, until: p.until || null }))
  if (changed.has('verifiedOn')) body.verifiedOn = d.verifiedOn || null
  // The day and the verdict are one answer
  if (changed.has('triedOn') || changed.has('triedResult')) Object.assign(body, { triedOn: d.triedOn || null, triedResult: d.triedResult === 'none' ? null : d.triedResult })
  return { body }
}
