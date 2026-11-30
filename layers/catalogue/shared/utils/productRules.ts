/**
 * Why a product can't be published yet (#28, PRD admin table, D2, D7).
 * The database refuses the same thing (product_publish_check); this gives
 * the admin the reasons in words first.
 */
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
  if (p.rateIsEstimate) out.push('The rate is still marked as an estimate')
  if (!p.termsOnFile) out.push('The partner\'s terms are not on file')
  if (!p.testedOn) out.push('Not yet tested in person')
  if (p.guestPricePesewas == null) out.push('No guest price: enter the rate')
  if (p.needsLicence && !p.licenceOnFile) out.push('Water and tour products need the operator\'s licence on file')
  if (p.partnershipStatus && p.partnershipStatus !== 'active') out.push('The partnership is not active')
  return out
}
