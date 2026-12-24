/**
 * Why a product can't be published yet (#28, PRD admin table, D2, D7).
 * The database refuses the same thing (product_publish_check); this gives
 * the admin the reasons in words first.
 */
const ESTIMATE = 'The rate is still marked as an estimate'

export interface PublishFacts {
  rateInWriting: boolean
  termsOnFile: boolean
  testedOn: string | null
  guestPricePesewas: number | null
  needsLicence: boolean
  licenceOnFile: boolean
  rateIsEstimate: boolean
  partnershipStatus?: string | null
}

export function publishBlockers(p: PublishFacts): string[] {
  const out: string[] = []
  if (!p.rateInWriting) out.push('The partner\'s rate in writing is not attached')
  if (p.rateIsEstimate) out.push(ESTIMATE)
  if (!p.termsOnFile) out.push('The partner\'s terms are not on file')
  if (!p.testedOn) out.push('Not yet tested in person')
  if (p.guestPricePesewas == null) out.push('No guest price: enter the rate')
  if (p.needsLicence && !p.licenceOnFile) out.push('Water and tour products need the operator\'s licence on file')
  if (p.partnershipStatus && p.partnershipStatus !== 'active') out.push('The partnership is not active')
  return out
}

/**
 * What stops a save that leaves a product published (#618, D281). Publishing
 * needs every check. A product already on sale may be saved with a blocker it
 * already had (Senchi's test flats were published by the seed on estimated
 * rates), so its photos or words can still be corrected; a blocker the save
 * itself adds is refused, and so is a new rate that is still an estimate.
 */
export function saveBlockers(before: PublishFacts & RateInputs & { status: string }, after: PublishFacts & RateInputs): string[] {
  const blockers = publishBlockers(after)
  if (before.status !== 'published') return blockers
  const standing = publishBlockers(before)
  const newRate = before.netRatePesewas !== after.netRatePesewas || before.publicPricePesewas !== after.publicPricePesewas || before.markupPercent !== after.markupPercent
  return blockers.filter(b => !standing.includes(b) || (b === ESTIMATE && newRate))
}

/** What the host types to set the price; the guest price is worked out from them */
export interface RateInputs { netRatePesewas: number | null, publicPricePesewas: number | null, markupPercent: number }
