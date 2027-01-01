/**
 * @fileoverview Catalogue schema (slice 1, issue #22)
 *
 * Platform-wide (D24): theme, policy_preset, interest_signup.
 * Tenant-owned, each with organization_id and RLS on membership:
 * partner_profile, product, schedule_rule, schedule_exception.
 *
 * Booking-side tables (slot, hold, quote, booking, booking_line, payment,
 * payout, guest, message, review) arrive with the slice that first uses
 * them, under the same rule; tests/unit/schema/rls-coverage.test.ts fails
 * if any table with organization_id lacks row-level security.
 *
 * All money is integer pesewas. See docs/code/20-catalogue-schema.md.
 */

import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { user } from './auth'
import { file } from './file'
import { organization, partnership } from './organization'
import type { CancellationTier } from './organization'

// ---------------------------------------------------------------------------
// Platform-wide
// ---------------------------------------------------------------------------

/**
 * Theme (D2). seeds/themes.json is the source; a seed loader upserts by
 * slug. Wording lives in `content`; product references in the bundle are
 * product slugs, resolved inside the host that sells them.
 */
export const theme = pgTable('theme', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  /** bookable | interest | hidden */
  status: text('status').notNull().default('hidden'),
  sortOrder: integer('sort_order').notNull().default(0),
  /** instant | on_request | quote | mixed (some items instant, some on request); null for interest-list themes */
  bookingMode: text('booking_mode'),
  /** policy_preset.slug */
  policyPresetSlug: text('policy_preset_slug'),
  /** How a group's split is paid (#548, D192): 'full' (all at once by the deadline, the default when null) or 'deposit' (each share's deposit part by the deadline, the rest by the balance date) */
  splitPays: text('split_pays'),
  /** The weekday a plan starts on when the guest hasn't chosen: 0 Sunday to 6 Saturday (#679, D294) */
  startDay: integer('start_day').notNull().default(6),
  /** Guests could book it from here (#715, D339): bookable with booking open, seen by the minute job; null while they can't. People waiting for it are told from this */
  openedAt: timestamp('opened_at', { withTimezone: true }),
  /** { min, max, aboveMaxBy } */
  groupSize: jsonb('group_size').$type<{ min: number, max: number, aboveMaxBy?: string }>(),
  /** [{ product, partner, label, booking }] by slug */
  defaultBundle: jsonb('default_bundle').$type<Array<Record<string, string>>>().notNull().default([]),
  /** product slugs */
  addOns: jsonb('add_ons').$type<string[]>().notNull().default([]),
  upsell: jsonb('upsell').$type<{ offers: boolean, maxAtCheckout?: number }>(),
  /** colours, fonts, radius (#25) */
  tokens: jsonb('tokens').$type<Record<string, string>>().notNull().default({}),
  photoSet: text('photo_set'),
  /** tagline, summary, intro, faqs, seo, interest, needs, wording */
  content: jsonb('content').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('theme_split_pays_check', sql`${t.splitPays} is null or ${t.splitPays} in ('full', 'deposit')`),
  check('theme_start_day_check', sql`${t.startDay} between 0 and 6`),
  check('theme_status_check', sql`${t.status} in ('bookable', 'interest', 'hidden')`),
  check('theme_booking_mode_check', sql`${t.bookingMode} is null or ${t.bookingMode} in ('instant', 'on_request', 'quote', 'mixed')`)
])

/**
 * A theme's unpublished edits from System → Themes (#124, D121): one draft per
 * theme, the whole editable record. Guests never read it; only the server
 * does (RLS on, no policy), so the public `theme` row stays what is live.
 */
export const themeDraft = pgTable('theme_draft', {
  themeId: uuid('theme_id').primaryKey().references(() => theme.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  updatedBy: uuid('updated_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
})

/**
 * Every version of a theme published from the back office (#124, D121), in
 * order. A theme with any version is owned by the back office: the seed no
 * longer overwrites it (D120). Server only (RLS on, no policy).
 */
export const themeVersion = pgTable('theme_version', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  themeId: uuid('theme_id').notNull().references(() => theme.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  changes: jsonb('changes').$type<string[]>().notNull().default([]),
  publishedBy: uuid('published_by').references(() => user.id, { onDelete: 'set null' }),
  publishedAt: timestamp('published_at').defaultNow().notNull()
}, t => [
  unique('theme_version_theme_version_unique').on(t.themeId, t.version),
  check('theme_version_version_check', sql`${t.version} >= 1`)
])

/** One refund step of a guest policy, longest notice first */
export interface RefundTier {
  minDaysBefore: number
  refundPercent: number
}

/**
 * Policy preset (PRD Policies, D9, D14). Bookings copy the preset they were
 * sold under, so editing a preset never changes an existing booking.
 */
export const policyPreset = pgTable('policy_preset', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  /** 100 = pay in full at booking */
  depositPercent: integer('deposit_percent').notNull().default(100),
  /** Balance due this many days before the date (null when paid in full) */
  balanceDaysBefore: integer('balance_days_before'),
  refundTiers: jsonb('refund_tiers').$type<RefundTier[]>().notNull().default([]),
  /** Free date changes allowed before the refund tiers apply */
  freeDateChanges: integer('free_date_changes').notNull().default(0),
  /** Partner-run: the item's own partner terms apply instead of refund tiers */
  usesPartnerTerms: boolean('uses_partner_terms').notNull().default(false),
  /** Guest-facing wording: summary, weather, partner cancellation */
  wording: jsonb('wording').$type<Record<string, string>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('policy_preset_deposit_check', sql`${t.depositPercent} between 1 and 100`)
])

/**
 * Interest sign-up (D2): a guest asking to hear when an interest-list theme
 * opens. Platform-wide; holds guest contact details, so no tenant role can
 * read it (RLS on, no policies) and it never goes into logs.
 */
export const interestSignup = pgTable('interest_signup', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  themeId: uuid('theme_id').notNull().references(() => theme.id, { onDelete: 'restrict' }),
  name: text('name'),
  phone: text('phone'),
  email: text('email'),
  /** Agreed to be contacted about this theme */
  consentAt: timestamp('consent_at').notNull(),
  /** Also agreed to offers */
  consentOffers: boolean('consent_offers').notNull().default(false),
  /** The exact sentence they ticked, and the privacy notice's version (#439, D133); null before #439 */
  consentWording: text('consent_wording'),
  consentVersion: text('consent_version'),
  /** When it reached us, by our own clock; `consent_at` is the phone's (D150). Null before #1331 */
  receivedAt: timestamp('received_at', { withTimezone: true }),
  source: text('source'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  /** The person asked to be forgotten (#47, #348, D125): name, phone and email were cleared; the count by theme stays */
  forgottenAt: timestamp('forgotten_at', { withTimezone: true })
}, t => [
  check('interest_signup_contact_check', sql`${t.phone} is not null or ${t.email} is not null or ${t.forgottenAt} is not null`)
])

/**
 * Platform setting (#216): a value 82Brands tunes without a release, by key,
 * e.g. `stay_suggest.weights` (the points the stay suggestions give).
 * Platform-wide; only sys-admins change it, through /api/admin routes that
 * audit every change. RLS on with no policies, like interest_signup.
 * One kind of row isn't a setting: `whatsapp.id:<hash>` joins a guest's number
 * to Meta's id for them, both as keyed hashes, written by the webhook (D520).
 */
export const platformSetting = pgTable('platform_setting', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
})

// ---------------------------------------------------------------------------
// Tenant-owned (organization_id + RLS)
// ---------------------------------------------------------------------------

/**
 * Partner profile (PRD Partner): the partner organisation's operating
 * details. Owned by the partner organisation; hosts it supplies can read it.
 * The agreement terms live on `partnership` (one per host).
 */
export const partnerProfile = pgTable('partner_profile', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .unique()
    .references(() => organization.id, { onDelete: 'cascade' }),
  /** One of PARTNER_TYPES (layers/catalogue/shared/utils/partnerTypes.ts) */
  partnerType: text('partner_type').notNull(),
  /** Business WhatsApp number for partner notices (D10); a business contact, not a guest's */
  whatsappContact: text('whatsapp_contact'),
  licenceFileId: uuid('licence_file_id').references(() => file.id, { onDelete: 'set null' }),
  licenceExpiresOn: date('licence_expires_on'),
  insuranceFileId: uuid('insurance_file_id').references(() => file.id, { onDelete: 'set null' }),
  insuranceExpiresOn: date('insurance_expires_on'),
  /** Schedule B safety documents (file ids) */
  safetyFileIds: jsonb('safety_file_ids').$type<string[]>().notNull().default([]),
  /** mobile_money | bank */
  payoutMethod: text('payout_method'),
  /** The payout gateway's recipient code. Never an account or phone number */
  payoutRecipientRef: text('payout_recipient_ref'),
  /** Paystack's subaccount code for the same account (#67, D290): a guest's payment is split to it at checkout. Never an account or phone number */
  payoutSubaccountRef: text('payout_subaccount_ref'),
  /** How a person recognises the account: the network and the number's last three digits ("MTN ••• 567"), never more (#67) */
  payoutHint: text('payout_hint'),
  /** When the account was last set, and from when it can be paid: an account the partner changed itself waits (System → Payments, #67) */
  payoutChangedAt: timestamp('payout_changed_at', { withTimezone: true }),
  payoutUsableFrom: timestamp('payout_usable_from', { withTimezone: true }),
  /** onboarding | active | paused | ended */
  status: text('status').notNull().default('onboarding'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  check('partner_profile_type_check', sql`${t.partnerType} in ('cruise', 'restaurant', 'resort', 'lodge', 'driver', 'cook', 'photographer', 'banner', 'food_trays', 'laundry', 'other')`),
  check('partner_profile_status_check', sql`${t.status} in ('onboarding', 'active', 'paused', 'ended')`),
  check('partner_profile_payout_method_check', sql`${t.payoutMethod} is null or ${t.payoutMethod} in ('mobile_money', 'bank')`)
])

/**
 * Product (PRD Product, D8 Schedule A). Owned by the host that lists it
 * (organization_id); supplied by supplier_organization_id, which is a
 * partner under partnership_id or the host itself (its own stays).
 * Days, start times and capacity per slot live in schedule_rule.
 */
export const product = pgTable('product', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  supplierOrganizationId: uuid('supplier_organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  /** Required for a partner's product; must link this host and this supplier */
  partnershipId: uuid('partnership_id'),
  slug: text('slug').notNull(),
  /** experience | meal | day_pass | stay_night | transfer | add_on */
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  /** file ids, first is the cover */
  photoFileIds: jsonb('photo_file_ids').$type<string[]>().notNull().default([]),
  /** Photos by link, first is the cover (#193). Null until set: only then may the seed add stock photos for testing; [] means none on purpose (#50) */
  photos: jsonb('photos').$type<{ src: string, alt: string, credit?: string }[]>(),
  /** Places to look around before booking (#137, D308): 360 photos, panoramas or wide photos by link. Null until set, as photos are; checked by cleanScenes() */
  scenes: jsonb('scenes').$type<{ name: string, src: string, alt: string, credit?: string, spread: number }[]>(),
  /** per_person | group | car | night */
  priceBasis: text('price_basis').notNull(),
  /** What we pay the partner per unit (net_rate basis) */
  netRatePesewas: integer('net_rate_pesewas'),
  /** Partner's public price per unit (commission basis) */
  publicPricePesewas: integer('public_price_pesewas'),
  commissionPercent: integer('commission_percent'),
  /** Our markup on the net rate (TRD: partner price plus 15% by default) */
  markupPercent: integer('markup_percent').notNull().default(15),
  /** Guest price per unit, set by the pricing engine on save; never by the browser */
  guestPricePesewas: integer('guest_price_pesewas'),
  /** True until a written rate replaces the estimate */
  rateIsEstimate: boolean('rate_is_estimate').notNull().default(true),
  included: jsonb('included').$type<string[]>().notNull().default([]),
  excluded: jsonb('excluded').$type<string[]>().notNull().default([]),
  meetingPoint: text('meeting_point'),
  durationMinutes: integer('duration_minutes'),
  /** Where the stop happens, for forecasts and travel times (#135, D181; #131): decimal degrees, both or neither */
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  /**
   * Its place in words (#1270, D467): the town it is in or near, its region, its country (GH) and what the host calls
   * the spot. The pin above and these are the host's own, never a map company's answer kept
   */
  placeTown: text('place_town'),
  placeRegion: text('place_region'),
  placeCountry: text('place_country'),
  placeLabel: text('place_label'),
  /** Happens outdoors, so the weather can spoil it (#135, D181) */
  outdoors: boolean('outdoors').notNull().default(false),
  /** The partner delivers photos to the group's album (#587, D208): a photographer. On a trip planned as a group they add a set from their portal */
  deliversPhotos: boolean('delivers_photos').notNull().default(false),
  /** The partner's lines for a weather warning (#135, D181): rain in an hour (mm) and wind (km/h); null means not that one. Both null: no warnings */
  weatherRainMm: real('weather_rain_mm'),
  weatherWindKmh: integer('weather_wind_kmh'),
  minGuests: integer('min_guests').notNull().default(1),
  maxGuests: integer('max_guests'),
  noticeHours: integer('notice_hours').notNull().default(24),
  /** Slots per day sellable without asking; beyond this the slot sells on request (D8) */
  dailyInstantAllotment: integer('daily_instant_allotment').notNull().default(0),
  /** instant | on_request | quote */
  bookingMode: text('booking_mode').notNull().default('on_request'),
  /**
   * Airport pick-ups (#540, D262): a car transfer that asks each arrival for its flight, landing
   * time, people, children's seats and big bags. Cars come from max_guests (seats a car) and
   * bags_per_car (4 when null); child_seats is how many the partner has (null: not said, 0: none);
   * pickup_wait_minutes is the partner's time from landing to the car leaving (45 when null)
   */
  airportPickup: boolean('airport_pickup').notNull().default(false),
  bagsPerCar: smallint('bags_per_car'),
  childSeats: smallint('child_seats'),
  pickupWaitMinutes: smallint('pickup_wait_minutes'),
  /**
   * Drops off at the airport for the flight home (#644, D298): a car transfer that asks each
   * departure for its flight, like a pick-up; dropoff_lead_minutes is how long before the flight
   * it gets there (System → Planner's when null). A product is a pick-up or a drop-off, not both
   */
  airportDropoff: boolean('airport_dropoff').notNull().default(false),
  dropoffLeadMinutes: smallint('dropoff_lead_minutes'),
  /**
   * What a car transfer is (#1012, D419): car | big_car | minibus | bus, or null for a car; max_guests is
   * how many it takes. `ride` names the ride it is one choice for ("Ride back to Accra"): the host's
   * products with the same ride are shown as one, and the guest picks the vehicle
   */
  vehicle: text('vehicle'),
  ride: text('ride'),
  /**
   * Its places follow the supplier's own list of cars (#1118, D527): as many as can go of that vehicle, taking
   * that many. The server writes them into the product's days; with none to send it comes off sale
   */
  fromFleet: boolean('from_fleet').notNull().default(false),
  /**
   * Priced trip by trip, from its supplier's own cars (#1121, D531): a quote needs where from and where to. Its guest
   * price is then the lowest a trip can cost, for "from" and never for a booking
   */
  tripPriced: boolean('trip_priced').notNull().default(false),
  /** Show guests how many places each departure has (off by default; some partners prefer not to) (#179) */
  showPlaces: boolean('show_places').notNull().default(false),
  /**
   * Stays only (#207, D46): who it suits, for the planner's suggestions. Occasion
   * slugs, feel (quiet, lively, romantic, family, group, solo, work), price band
   * (light, middle, treat), a `together` key shared by units at one place that
   * can be booked together for a group, and `comfortableFor`, how many it suits
   * when that's fewer than it sleeps (a studio sleeps 2, suits 1, #214). And who may
   * stay (#866, D375): `adultsOnly`, and `cots`, how many it has (0 none; absent: not said).
   * Null until set.
   */
  stayFit: jsonb('stay_fit').$type<{ suits?: string[], feel?: string[], band?: 'light' | 'middle' | 'treat', together?: string | null, comfortableFor?: number, adultsOnly?: true, cots?: number }>(),
  /** Stays: the fewest nights a booking may have, whatever the arrival day (#215); a schedule rule may ask for more on its days */
  minNights: smallint('min_nights').notNull().default(1),
  /**
   * Stays: weekend and peak rates over the product's own rate, which is the weekday rate (#209, D313).
   * Each rate is in the product's own basis (the partner's net rate or public price); its guest price is
   * worked out by the pricing engine on save, never by the browser. Null: those nights cost the weekday rate
   */
  weekendRatePesewas: integer('weekend_rate_pesewas'),
  weekendGuestPricePesewas: integer('weekend_guest_price_pesewas'),
  peakRatePesewas: integer('peak_rate_pesewas'),
  peakGuestPricePesewas: integer('peak_guest_price_pesewas'),
  /** The nights the weekend rate is for, 0 = Sunday … 6 = Saturday; a night is the date it starts on */
  weekendNights: smallint('weekend_nights').array().notNull().default(sql`'{5,6}'::smallint[]`),
  /** The runs of nights the peak rate is for, first and last night included */
  peakDates: jsonb('peak_dates').$type<{ from: string, to: string, name: string }[]>().notNull().default([]),
  /** The fewest nights for an arrival on a peak night; null for the stay's usual */
  peakMinNights: smallint('peak_min_nights'),
  /**
   * Stays: the whole this one is a part of (#274, D63, D314): F5a and F5b are parts of F5. The same space, so on
   * any night selling the whole takes its parts and selling a part takes the whole; parts don't take each other.
   * One level: a part has no parts of its own. The server keeps whole and part with one host and one supplier
   */
  partOfProductId: uuid('part_of_product_id'),
  /** Only when this partner's Schedule A row is shorter than the agreement's scale */
  partnerCancellation: jsonb('partner_cancellation').$type<CancellationTier[]>(),
  policyPresetId: uuid('policy_preset_id').references(() => policyPreset.id, { onDelete: 'set null' }),
  // Publishing checks (D2, D7, PRD admin): every one true before publishing
  rateInWriting: boolean('rate_in_writing').notNull().default(false),
  termsOnFile: boolean('terms_on_file').notNull().default(false),
  /** Water and tour products: operator licence and insurance on file (D7) */
  needsLicence: boolean('needs_licence').notNull().default(false),
  licenceOnFile: boolean('licence_on_file').notNull().default(false),
  testedOn: date('tested_on'),
  testedBy: uuid('tested_by').references(() => user.id, { onDelete: 'set null' }),
  /**
   * The partner checks this product needs in date to be published and stay
   * on sale (#136, D166): kinds from CHECK_KINDS (trust.ts). A water or tour
   * product (needs_licence) must require insurance and a licence. The server
   * keeps licence_on_file in step with them.
   */
  requiredChecks: text('required_checks').array().notNull().default(sql`'{}'::text[]`),
  /** On the in-stay menu (#66, D309): no | also (sold on the site too) | only (never on the public site, its API or a plan) */
  inStay: text('in_stay').notNull().default('no'),
  /** draft | published | unpublished */
  status: text('status').notNull().default('draft'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  uniqueIndex('product_org_slug_idx').on(t.organizationId, t.slug),
  // Lets child rows prove they belong to the same organisation
  unique('product_id_org_unique').on(t.id, t.organizationId),
  // The partnership must be between this host and this supplier
  foreignKey({
    name: 'product_partnership_match_fk',
    columns: [t.partnershipId, t.organizationId, t.supplierOrganizationId],
    foreignColumns: [partnership.id, partnership.hostOrganizationId, partnership.partnerOrganizationId]
  }).onDelete('restrict'),
  // A part belongs to a whole of the same host (#274); a whole with parts is never deleted from under them
  foreignKey({
    name: 'product_part_of_same_org_fk',
    columns: [t.partOfProductId, t.organizationId],
    foreignColumns: [t.id, t.organizationId]
  }).onDelete('restrict'),
  index('product_part_of_idx').on(t.partOfProductId).where(sql`${t.partOfProductId} is not null`),
  check('product_part_of_check', sql`${t.partOfProductId} is null or (${t.partOfProductId} <> ${t.id} and ${t.kind} = 'stay_night' and ${t.priceBasis} = 'night')`),
  check('product_from_fleet_check', sql`not ${t.fromFleet} or (${t.kind} = 'transfer' and ${t.priceBasis} = 'car' and ${t.maxGuests} is not null)`),
  check('product_trip_priced_check', sql`not ${t.tripPriced} or (${t.fromFleet} and not ${t.airportPickup} and not ${t.airportDropoff})`),
  check('product_kind_check', sql`${t.kind} in ('experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on')`),
  check('product_place_check', sql`(${t.lat} is null) = (${t.lng} is null) and (${t.lat} is null or (${t.lat} between -90 and 90 and ${t.lng} between -180 and 180))`),
  check('product_place_words_check', sql`char_length(${t.placeTown}) between 1 and 80 and char_length(${t.placeRegion}) between 1 and 80 and char_length(${t.placeLabel}) between 1 and 120 and ${t.placeCountry} ~ '^[A-Z]{2}$'`),
  check('product_weather_check', sql`(${t.weatherRainMm} is null or ${t.weatherRainMm} > 0) and (${t.weatherWindKmh} is null or ${t.weatherWindKmh} > 0)`),
  check('product_price_basis_check', sql`${t.priceBasis} in ('per_person', 'group', 'car', 'night')`),
  check('product_booking_mode_check', sql`${t.bookingMode} in ('instant', 'on_request', 'quote')`),
  check('product_status_check', sql`${t.status} in ('draft', 'published', 'unpublished')`),
  check('product_in_stay_check', sql`${t.inStay} in ('no', 'also', 'only') and (${t.inStay} = 'no' or ${t.kind} <> 'stay_night')`),
  check('product_money_check', sql`coalesce(${t.netRatePesewas}, 0) >= 0 and coalesce(${t.publicPricePesewas}, 0) >= 0 and coalesce(${t.guestPricePesewas}, 0) >= 0`),
  check('product_guests_check', sql`${t.minGuests} >= 1 and (${t.maxGuests} is null or ${t.maxGuests} >= ${t.minGuests})`),
  check('product_counts_check', sql`${t.noticeHours} >= 0 and ${t.dailyInstantAllotment} >= 0 and ${t.markupPercent} >= 0`),
  check('product_min_nights_check', sql`${t.minNights} between 1 and 30`),
  // Weekend and peak rates are for nights only, each with its guest price and never below the weekday price (#209, D313)
  check('product_stay_rates_check', sql`(${t.weekendRatePesewas} is null) = (${t.weekendGuestPricePesewas} is null) and (${t.peakRatePesewas} is null) = (${t.peakGuestPricePesewas} is null)
    and (${t.priceBasis} = 'night' or (${t.weekendRatePesewas} is null and ${t.peakRatePesewas} is null and ${t.peakMinNights} is null))
    and (${t.weekendGuestPricePesewas} is null or (${t.guestPricePesewas} is not null and ${t.weekendRatePesewas} >= 0 and ${t.weekendGuestPricePesewas} >= ${t.guestPricePesewas}))
    and (${t.peakGuestPricePesewas} is null or (${t.guestPricePesewas} is not null and ${t.peakRatePesewas} >= 0 and ${t.peakGuestPricePesewas} >= ${t.guestPricePesewas}))
    and (${t.peakMinNights} is null or ${t.peakMinNights} between 1 and 30)`),
  check('product_weekend_nights_check', sql`cardinality(${t.weekendNights}) between 1 and 6 and ${t.weekendNights} <@ array[0,1,2,3,4,5,6]::smallint[]`),
  // Only a transfer priced by the car drops off at the airport, and a pick-up is its own product (#644, D298)
  check('product_airport_dropoff_check', sql`(not ${t.airportDropoff} or (${t.kind} = 'transfer' and ${t.priceBasis} = 'car' and not ${t.airportPickup})) and (${t.dropoffLeadMinutes} is null or ${t.dropoffLeadMinutes} between 60 and 360)`),
  // Only a transfer priced by the car, whose places are known, is a vehicle to choose (#1012, D419)
  check('product_ride_check', sql`(${t.vehicle} is null or (${t.vehicle} in ('car', 'big_car', 'minibus', 'bus') and ${t.kind} = 'transfer' and ${t.priceBasis} = 'car')) and (${t.ride} is null or (${t.kind} = 'transfer' and ${t.priceBasis} = 'car' and ${t.maxGuests} is not null and char_length(${t.ride}) between 2 and 60))`),
  // Only a transfer priced by the car picks up from the airport (#540, D262)
  check('product_airport_pickup_check', sql`(not ${t.airportPickup} or (${t.kind} = 'transfer' and ${t.priceBasis} = 'car')) and (${t.bagsPerCar} is null or ${t.bagsPerCar} between 1 and 20) and (${t.childSeats} is null or ${t.childSeats} between 0 and 20) and (${t.pickupWaitMinutes} is null or ${t.pickupWaitMinutes} between 0 and 180)`),
  check('product_required_checks_check', sql`${t.requiredChecks} <@ array['gta_licence', 'boat_registration', 'life_jackets', 'insurance', 'vehicle_roadworthy', 'food_hygiene']::text[]`),
  // A partner's product needs its partnership; a host's own product needs none
  check('product_partnership_check', sql`(${t.supplierOrganizationId} = ${t.organizationId}) = (${t.partnershipId} is null)`),
  // Publishing needs every check (water and tour products also need the licence)
  check('product_publish_check', sql`${t.status} <> 'published' or (${t.rateInWriting} and ${t.termsOnFile} and ${t.testedOn} is not null and ${t.guestPricePesewas} is not null and (not ${t.needsLicence} or ${t.licenceOnFile}))`)
])

/**
 * Schedule rule (PRD): when a product runs. Slots are generated from these
 * in slice 2. Times are local Ghana time (GMT, no daylight saving).
 */
export const scheduleRule = pgTable('schedule_rule', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull(),
  /** 0 = Sunday … 6 = Saturday */
  daysOfWeek: smallint('days_of_week').array().notNull(),
  /** 'HH:MM' local start times; an empty list for stays (one slot per night) */
  startTimes: text('start_times').array().notNull(),
  capacityPerSlot: integer('capacity_per_slot').notNull(),
  /** Stays: the fewest nights for an arrival on these days, e.g. 2 from Friday and Saturday (#215); null = the product's own minimum */
  minNights: smallint('min_nights'),
  validFrom: date('valid_from').notNull(),
  validTo: date('valid_to'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({
    name: 'schedule_rule_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('cascade'),
  check('schedule_rule_capacity_check', sql`${t.capacityPerSlot} > 0`),
  check('schedule_rule_min_nights_check', sql`${t.minNights} is null or ${t.minNights} between 1 and 30`),
  check('schedule_rule_days_check', sql`cardinality(${t.daysOfWeek}) > 0 and ${t.daysOfWeek} <@ array[0,1,2,3,4,5,6]::smallint[]`),
  check('schedule_rule_dates_check', sql`${t.validTo} is null or ${t.validTo} >= ${t.validFrom}`)
])

/** What a partner writes for one experience (#138, D292); checked by `listingProblems()` (partnerListing.ts) */
export interface ListingDetails {
  name: string
  description: string
  kind: 'experience' | 'meal' | 'add_on'
  priceBasis: 'per_person' | 'group'
  /** The partner's own price per unit: its net rate, or its public price when the agreement is a commission */
  pricePesewas: number | null
  included: string[]
  excluded: string[]
  meetingPoint: string
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  noticeHours: number
  outdoors: boolean
  /** When it runs, for a new one: 0 = Sunday … 6 = Saturday, 'HH:MM', and how many guests (or groups, priced by the group) at each time. A change to one on sale leaves its days alone */
  days: number[]
  times: string[]
  places: number | null
  /** Photos in order, the cover first (#744): the partner's own uploads, and on a change those the product already has. Not there on one written before photos: read it as the product's own */
  photos?: { src: string, alt: string, credit?: string }[]
}

/**
 * A partner's own listing (#138, D292): a new experience, or a change to one
 * of its products, written by the partner and decided by the host. It is
 * never on sale itself: accepting it writes the host's product, which is
 * published only through the usual checks. Owned by the host
 * (organization_id); the partner reads its own through the server.
 */
export const partnerListing = pgTable('partner_listing', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  partnerOrganizationId: uuid('partner_organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  partnershipId: uuid('partnership_id').notNull(),
  /** The product it changes; null for a new one until it is accepted, then the product it became */
  productId: uuid('product_id'),
  /** new | change */
  kind: text('kind').notNull(),
  /** draft | submitted | changes | accepted | declined */
  status: text('status').notNull().default('draft'),
  details: jsonb('details').$type<ListingDetails>().notNull(),
  /** A change: the product as it was when the partner started it, so accepting it writes only what the partner changed */
  base: jsonb('base').$type<ListingDetails>(),
  /** What the price in `details` is: the net rate, or the public price on a commission. An agreement that changed since refuses the answer */
  rateBasis: text('rate_basis').notNull(),
  createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  /** The host's decision and the note the partner reads */
  decisionNote: text('decision_note'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decidedBy: uuid('decided_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  // The agreement must link this host and this partner, and the product must be this host's
  foreignKey({
    name: 'partner_listing_partnership_match_fk',
    columns: [t.partnershipId, t.organizationId, t.partnerOrganizationId],
    foreignColumns: [partnership.id, partnership.hostOrganizationId, partnership.partnerOrganizationId]
  }).onDelete('cascade'),
  foreignKey({
    name: 'partner_listing_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('cascade'),
  index('partner_listing_host_idx').on(t.organizationId, t.status),
  index('partner_listing_partner_idx').on(t.partnerOrganizationId, t.status),
  // One change to a product at a time
  uniqueIndex('partner_listing_open_change_idx').on(t.productId).where(sql`${t.status} in ('draft', 'submitted', 'changes')`),
  check('partner_listing_kind_check', sql`${t.kind} in ('new', 'change') and (${t.kind} = 'new' or ${t.productId} is not null)`),
  check('partner_listing_status_check', sql`${t.status} in ('draft', 'submitted', 'changes', 'accepted', 'declined')`)
])

/**
 * A photo a partner uploaded for one of its listings (#744, D324). The
 * picture is drawn again by the server at four widths and kept in the
 * private store under this id; `/api/photos/<id>/<width>.webp` serves it, to
 * guests only while a product on sale shows it. What it shows, its order and
 * whether it is used are the listing's and the product's, never here: a row
 * nothing names is destroyed by the nightly job. The partner's members read;
 * the host's once the listing is sent. Only the server writes.
 */
export const productPhoto = pgTable('product_photo', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  /** The host the listing is for. Restrict: its stored copies must go first */
  organizationId: uuid('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  partnerOrganizationId: uuid('partner_organization_id').references(() => organization.id, { onDelete: 'set null' }),
  /** The listing it was added to; null once that is deleted, and then only the nightly job sees it */
  listingId: uuid('listing_id').references(() => partnerListing.id, { onDelete: 'set null' }),
  uploadedBy: uuid('uploaded_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('product_photo_listing_idx').on(t.listingId),
  index('product_photo_created_idx').on(t.createdAt)
])

/** Schedule exception: a closed date or changed capacity for one product */
export const scheduleException = pgTable('schedule_exception', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull(),
  onDate: date('on_date').notNull(),
  closed: boolean('closed').notNull().default(true),
  /** Capacity per slot that day, when not closed */
  capacity: integer('capacity'),
  note: text('note'),
  /**
   * The partner that closed the date itself (#745, D325); null when the host set it. The partner opens only
   * its own again. A day the host had given other places keeps them in `capacity` while closed, and gets them back
   */
  closedByOrganizationId: uuid('closed_by_organization_id').references(() => organization.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, t => [
  foreignKey({
    name: 'schedule_exception_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('cascade'),
  uniqueIndex('schedule_exception_product_date_idx').on(t.productId, t.onDate),
  check('schedule_exception_closed_by_check', sql`${t.closedByOrganizationId} is null or ${t.closed}`),
  check('schedule_exception_capacity_check', sql`${t.closed} or (${t.capacity} is not null and ${t.capacity} >= 0)`)
])

/**
 * Slot (#34, TRD Availability): one bookable departure, or one night of a
 * stay, made from the schedule rules and exceptions for the next `slotDays`
 * (System → Bookings, 120 by default) by
 * a nightly job (`syncSlots`). Holds and bookings (slice 3) count against it:
 * free space is capacity minus booked minus held. A rule with no start times
 * makes one all-day slot (start_time ''). A slot with holds or bookings is
 * never deleted when the rules change; it is closed instead.
 */
export const slot = pgTable('slot', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull(),
  onDate: date('on_date').notNull(),
  /** 'HH:MM' local start (Ghana time); '' for all day */
  startTime: text('start_time').notNull().default(''),
  capacity: integer('capacity').notNull(),
  /** Closed that day by an exception, or no longer in the rules but holding bookings */
  closed: boolean('closed').notNull().default(false),
  held: integer('held').notNull().default(0),
  booked: integer('booked').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  foreignKey({
    name: 'slot_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('cascade'),
  uniqueIndex('slot_product_date_time_idx').on(t.productId, t.onDate, t.startTime),
  check('slot_counts_check', sql`${t.capacity} >= 0 and ${t.held} >= 0 and ${t.booked} >= 0`)
])

/**
 * How often guests save each product, per day (#229, D51). Counts only:
 * no guest, device or address is stored. The host and the supplying
 * partner can read their products' rows; only the server writes.
 */
export const productSaveDay = pgTable('product_save_day', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull(),
  onDate: date('on_date').notNull(),
  saves: integer('saves').notNull().default(0),
  unsaves: integer('unsaves').notNull().default(0)
}, t => [
  foreignKey({
    name: 'product_save_day_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('cascade'),
  uniqueIndex('product_save_day_product_date_idx').on(t.productId, t.onDate),
  check('product_save_day_counts_check', sql`${t.saves} >= 0 and ${t.unsaves} >= 0`)
])

/**
 * The treasure trail of one product (#128, D306): stories and viewpoints
 * pinned to places on a walk or a boat trip. `draft` is what the host or the
 * supplying partner is writing; `live` is the copy guests see, written only
 * when the host publishes (null: not published). `version` goes up with each
 * save or publish, so two people can't overwrite each other. Nothing about
 * guests: what a phone has found stays on the phone. The host's and the
 * supplier's members read (RLS); only the server writes.
 */
export const trail = pgTable('trail', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull(),
  draft: jsonb('draft').$type<Record<string, unknown>>().notNull(),
  live: jsonb('live').$type<Record<string, unknown>>(),
  version: integer('version').notNull().default(1),
  updatedBy: uuid('updated_by').references(() => user.id, { onDelete: 'set null' }),
  publishedBy: uuid('published_by').references(() => user.id, { onDelete: 'set null' }),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull()
}, t => [
  unique('trail_product_unique').on(t.productId),
  foreignKey({
    name: 'trail_product_same_org_fk',
    columns: [t.productId, t.organizationId],
    foreignColumns: [product.id, product.organizationId]
  }).onDelete('cascade'),
  check('trail_version_check', sql`${t.version} >= 1`),
  check('trail_published_check', sql`(${t.live} is null) = (${t.publishedAt} is null)`)
])

/**
 * A partner's licence, certificate or safety check, kept by the host that saw
 * it (#136, D166). The guest never sees the record, only the sentence its
 * kind gives (CHECK_KINDS in trust.ts) while it is in date. A renewal is a
 * new record; a wrong one is archived, never deleted. The document, when
 * there is one, is a file in the host's own store (#267): the composite key
 * refuses another organisation's file. Host members read (RLS); only the
 * server writes.
 */
export const partnerCheck = pgTable('partner_check', {
  id: uuid('id').primaryKey().$default(() => uuidv7()),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organization.id, { onDelete: 'restrict' }),
  partnershipId: uuid('partnership_id').notNull(),
  partnerOrganizationId: uuid('partner_organization_id').notNull(),
  kind: text('kind').notNull(),
  /** The day the host saw the document or did the check */
  checkedOn: date('checked_on').notNull(),
  /** The day it runs out (a check the host did: when to check again) */
  expiresOn: date('expires_on').notNull(),
  fileId: uuid('file_id'),
  /** Staff only, never shown to guests; no ID or card numbers */
  note: text('note'),
  checkedBy: uuid('checked_by').references(() => user.id, { onDelete: 'set null' }),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  archivedBy: uuid('archived_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
}, t => [
  index('partner_check_partner_idx').on(t.organizationId, t.partnerOrganizationId, t.kind),
  foreignKey({
    name: 'partner_check_partnership_match_fk',
    columns: [t.partnershipId, t.organizationId, t.partnerOrganizationId],
    foreignColumns: [partnership.id, partnership.hostOrganizationId, partnership.partnerOrganizationId]
  }).onDelete('restrict'),
  foreignKey({
    name: 'partner_check_file_same_org_fk',
    columns: [t.fileId, t.organizationId],
    foreignColumns: [file.id, file.organizationId]
  }).onDelete('restrict'),
  check('partner_check_kind_check', sql`${t.kind} in ('gta_licence', 'boat_registration', 'life_jackets', 'insurance', 'vehicle_roadworthy', 'food_hygiene')`),
  check('partner_check_dates_check', sql`${t.expiresOn} >= ${t.checkedOn}`),
  check('partner_check_note_check', sql`${t.note} is null or char_length(${t.note}) between 1 and 300`)
])
