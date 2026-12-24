/**
 * The kinds of partner (#28), one list for the routes and every screen; the
 * database's check (server/database/schema/catalogue.ts) lists the same ones,
 * and partner-types.test.ts fails if they differ. Photographer, branded
 * banner, food trays and laundry supply the occasions' add-ons (#94).
 */
export const PARTNER_TYPES = ['cruise', 'restaurant', 'resort', 'lodge', 'driver', 'cook', 'photographer', 'banner', 'food_trays', 'laundry', 'other'] as const
export type PartnerType = typeof PARTNER_TYPES[number]

/** What each kind of partner does, in guests' words */
export const PARTNER_TYPE_LABEL: Record<string, string> = {
  cruise: 'Boat cruises', restaurant: 'Restaurant', resort: 'Resort', lodge: 'Lodge', driver: 'Transport', cook: 'Private cook',
  photographer: 'Photographer', banner: 'Branded banners', food_trays: 'Food trays', laundry: 'Laundry', other: 'Partner'
} satisfies Record<PartnerType, string>

/** The back office's picker: the guests' words, said more fully where staff need it */
const PICKER: Partial<Record<PartnerType, string>> = { driver: 'Driver / transport', banner: 'Branded banner', other: 'Other' }
export const PARTNER_TYPE_ITEMS = PARTNER_TYPES.map(value => ({ value, label: PICKER[value] ?? PARTNER_TYPE_LABEL[value]! }))
