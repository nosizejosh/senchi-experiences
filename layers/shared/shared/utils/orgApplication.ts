/**
 * A business's application to sell on the platform (#68, D291): its fields,
 * what is missing before it can be sent, and what each state means to the
 * person reading. Pure; the server checks the same things the page does.
 */
export type ApplicationStatus = 'draft' | 'submitted' | 'changes' | 'approved' | 'declined'

/** A host runs its own place and guests; a creator (#138, D292) guides, cooks or makes, and sells through a host as its partner; `rides` owns cars for hire (#1120, D530), and becomes 82Brands' own partner; an organiser (#892, D415) runs group trips and becomes neither. Organisers fill in their own form, at /organise */
export type ApplicationKind = 'host' | 'creator' | 'organiser' | 'rides'
/** How far a car owner goes (#1120) */
export type Reach = 'town' | 'region' | 'anywhere'

export interface ApplicationFields {
  kind: ApplicationKind
  businessType: 'person' | 'registered' | null
  registrationNumber: string | null
  about: string | null
  area: string | null
  contactName: string | null
  contactPhone: string | null
  licence: 'have' | 'applied' | 'none' | null
  licenceFileId: string | null
  /** A car owner's (#1120): the city or region its day prices are inside, and how far it goes */
  homeArea: string | null
  reach: Reach | null
}

export const APPLICATION_LIMITS = { registrationNumber: 40, about: 1000, area: 120, contactName: 100, contactPhone: 20 } as const
/** Fewer words than this say too little for 82Brands to decide on */
export const ABOUT_MIN = 40

/** Files, archived ones included, a business may keep until it is approved: its licence, and a few more tries */
export const APPLICANT_FILES_MAX = 10
/** …and for each car on a car owner's list: two papers, and another try (#1120) */
export const APPLICANT_FILES_A_CAR = 3

/** The business may edit and send it only in these states */
export const canEditApplication = (s: ApplicationStatus) => s === 'draft' || s === 'changes'

const phoneOk = (p: string) => /^\+?\d{9,15}$/.test(p.replace(/[\s().-]/g, ''))

/** What is still missing, one line per field, in the form's order; empty when it can be sent */
export function applicationProblems(a: ApplicationFields, cars: { count: number, unpriced: number } = { count: 0, unpriced: 0 }): { field: keyof ApplicationFields | 'cars', message: string }[] {
  const out: { field: keyof ApplicationFields | 'cars', message: string }[] = []
  const need = (field: keyof ApplicationFields | 'cars', ok: unknown, message: string) => {
    if (!ok) out.push({ field, message })
  }
  if (a.kind === 'rides') {
    need('contactName', (a.contactName?.trim().length ?? 0) >= 2, 'Give your name.')
    need('contactPhone', a.contactPhone && phoneOk(a.contactPhone), 'Give a number we can ring.')
    need('area', (a.area?.trim().length ?? 0) >= 2, 'Say where you keep your cars.')
    need('homeArea', a.homeArea, 'Choose your area.')
    need('reach', a.reach, 'Say how far you go.')
    need('businessType', a.businessType, 'Say whether the business is registered.')
    if (a.businessType === 'registered') need('registrationNumber', a.registrationNumber?.trim(), 'Give the business\'s registration number.')
    need('cars', cars.count > 0, 'Add at least one car.')
    if (cars.count) need('cars', !cars.unpriced, cars.unpriced === 1 ? '1 of your cars needs a price.' : `${cars.unpriced} of your cars need a price.`)
    return out
  }
  need('about', (a.about?.trim().length ?? 0) >= ABOUT_MIN, `Say what you'd like to sell, in at least ${ABOUT_MIN} characters.`)
  need('area', (a.area?.trim().length ?? 0) >= 2, 'Say where: the town and region.')
  need('businessType', a.businessType, 'Say whether you\'re a registered business.')
  if (a.businessType === 'registered') need('registrationNumber', a.registrationNumber?.trim(), 'Give the business\'s registration number.')
  need('licence', a.licence, 'Say whether you have a Ghana Tourism Authority licence.')
  if (a.licence === 'have') need('licenceFileId', a.licenceFileId, 'Choose the licence from your Files.')
  need('contactName', (a.contactName?.trim().length ?? 0) >= 2, 'Say who we should talk to.')
  need('contactPhone', a.contactPhone && phoneOk(a.contactPhone), 'Give a phone number we can ring.')
  return out
}

/** What each state says to the business */
export const APPLICATION_WORDS: Record<ApplicationStatus, { label: string, title: string, text: string, color: 'neutral' | 'info' | 'warning' | 'success' | 'error' }> = {
  draft: { label: 'Not sent yet', title: 'Tell us about your business', text: 'Fill in your application and send it. 82Brands reads every one before a business can sell.', color: 'neutral' },
  submitted: { label: 'With 82Brands', title: 'We\'re reading your application', text: 'We\'ll email your owners and admins when we\'ve decided. You can\'t change it while we read it.', color: 'info' },
  changes: { label: 'Needs a change', title: 'We need something more', text: 'Read our note, change your application and send it again.', color: 'warning' },
  approved: { label: 'Approved', title: 'You\'re a host', text: 'Your Catalogue is open. Add what you sell, then publish it.', color: 'success' },
  declined: { label: 'Declined', title: 'We can\'t take this on', text: 'Our note says why. Write to us if something has changed: we can open it again.', color: 'error' }
}

/** The same, for a guide, cook or maker (#138) */
const CREATOR_WORDS: Partial<typeof APPLICATION_WORDS> = {
  draft: { ...APPLICATION_WORDS.draft, title: 'Tell us about what you do', text: 'Fill in your application and send it. 82Brands reads every one before anyone can sell.' },
  approved: { label: 'Approved', title: 'You\'re a partner', text: 'Open Your experiences, write your first one and send it to your host.', color: 'success' }
}

/** The same, for a tour organiser (#892): in emails and System; their own page has its own words */
const ORGANISER_WORDS: Partial<typeof APPLICATION_WORDS> = {
  draft: { ...APPLICATION_WORDS.draft, title: 'Finish your organiser page', text: 'Fill in your page and send it. A person reads every one before anyone else sees it.' },
  submitted: { ...APPLICATION_WORDS.submitted, title: 'A person is reading your page', text: 'Someone will ring you, then you\'ll get an email with the answer.' },
  changes: { ...APPLICATION_WORDS.changes, text: 'Read the note, change your page and send it again.' },
  approved: { label: 'Approved', title: 'Your page is live', text: 'Plan a day, share it with Plan it together, then open it for people to join.', color: 'success' },
  declined: { ...APPLICATION_WORDS.declined, text: 'The note says why. Write to us if something has changed: we can open it again.' }
}
/** The same, for a car owner (#1120, D530). Their agreement is with 82Brands, so nothing here sends them to anybody else */
const RIDES_WORDS: Partial<typeof APPLICATION_WORDS> = {
  draft: { ...APPLICATION_WORDS.draft, title: 'Tell us about you and your cars', text: 'It saves as you go. A person at 82Brands reads it and rings you. Guests see nothing until we\'ve said yes.' },
  submitted: { ...APPLICATION_WORDS.submitted, title: '82Brands is reading it', text: 'You can\'t change your answers while we read them, but you can add papers.' },
  changes: { ...APPLICATION_WORDS.changes, text: 'Read our note, change what it asks and send it again.' },
  approved: { label: 'Approved', title: 'You\'re in', text: 'Each car can go once its papers are checked: see what each one needs in Your cars. Guests can\'t book a car by itself on the site yet; that comes next.', color: 'success' }
}
export const REACH_WORDS: Record<Reach, string> = { town: 'My town', region: 'My region', anywhere: 'Anywhere' }

export const applicationWords = (kind: ApplicationKind, status: ApplicationStatus) => (kind === 'rides' ? RIDES_WORDS[status] : kind === 'creator' ? CREATOR_WORDS[status] : kind === 'organiser' ? ORGANISER_WORDS[status] : undefined) ?? APPLICATION_WORDS[status]

export const KIND_WORDS = {
  host: { label: 'My own place or business', text: 'I run it and look after my own guests: a stay, a farm, a boat company.' },
  creator: { label: 'What I guide, cook or make', text: 'A host sells it with their stays and trips, and I\'m paid for each one.' },
  rides: { label: 'Cars for hire', text: 'The cars, minibuses or buses you hire out.' },
  organiser: { label: 'Group trips I organise', text: 'I bring the group; each person pays their own share on the site.' }
} as const

export const LICENCE_WORDS = { have: 'Has one', applied: 'Applied, waiting', none: 'None' } as const
export const BUSINESS_WORDS = { person: 'A person, not registered', registered: 'A registered business' } as const

/** What 82Brands confirms before it approves; every one is needed, and each is kept in the audit log */
export const APPROVAL_CHECKS = [
  { key: 'identity', host: 'I spoke to the contact and know who runs this business', creator: 'I spoke to them and saw their ID', organiser: 'I spoke to them and saw their ID', rides: 'I spoke to them and saw their ID' },
  { key: 'licence', host: 'It holds the licences it needs for what it wants to sell, or needs none', creator: 'They hold the licences they need for what they want to sell, or need none', organiser: 'They hold the licence they need to run group trips, or need none', rides: 'I read each car and its price, and asked who drives them' },
  { key: 'agreement', host: 'It has signed our agreement, which says how and when we pay it', creator: 'They\'ve signed our partner agreement', organiser: 'They\'ve signed our organiser agreement', rides: 'They\'ve signed our car owners\' agreement' }
] as const
export type ApprovalCheck = typeof APPROVAL_CHECKS[number]['key']
