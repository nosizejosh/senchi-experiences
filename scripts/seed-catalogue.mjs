#!/usr/bin/env node
/**
 * Loads the catalogue seeds into the database (issues #23, #24; D29).
 *
 * - seeds/themes.json and seeds/policy-presets.json are platform content kept
 *   in the repository: upserted by slug, so the repository wins.
 * - seeds/promo-codes.json: offer codes (#275, D100), loaded once: a code
 *   already in the database is never changed by the seed. After that they
 *   are changed in System → Gift cards and codes (#62, D171).
 * - seeds/partners.json creates Senchi Retreat (if missing), the launch
 *   partners, their profiles, partnerships and draft products, but only what
 *   does not exist yet. Once seeded, partners and products belong to the
 *   admin (#28) and this script never overwrites them.
 *
 * - seeds/stock-photos.json gives products with no photos a stock photo for
 *   testing, until its stockUntil date (#193); never replaces real ones. Its
 *   themeHeroes do the same for occasion pages' hero photos (#113).
 *
 * - seeds/test-stays.json adds three made-up test lodges with published stays
 *   for testing the Stays door, once each, until the same date (#203), and
 *   Senchi Retreat's own units as test stays the host supplies itself (#207).
 *   Each stay's fit (who it suits) is filled only while it was never set.
 *   Its pickups add a made-up test driver with a published airport pick-up
 *   (#540, D262), once, until the same date. Its walks add a made-up guide with a
 *   published walk and its treasure trail (#128), once, until the same date.
 *
 * With NUXT_SITE_ENV=production (production's migration job, D132) it loads
 * no test data: no stock photos, test lodges, test units, test pick-ups or test walk.
 *
 * Safe to run again and again; runs after every migration in migrate.yml and
 * twice in the smoke test. One transaction: all or nothing.
 *
 * The checks need the test data whatever the day: `--for-checks` (the smoke test,
 * and a local database made like it) loads it past its end dates (#1014). A dozen
 * check scripts use the test lodges, pick-ups and walk; from 8 Feb 2027 they would
 * have failed on every pull request. Never with NUXT_SITE_ENV=production, and never
 * in migrate.yml, whose staging lets the test data end.
 *
 * Usage: NUXT_DATABASE_URL=postgres://… node scripts/seed-catalogue.mjs [--for-checks]
 * Prints counts only (no guest data exists in these tables).
 */
import { randomInt, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = name => JSON.parse(readFileSync(join(root, 'seeds', name), 'utf8'))
const themes = read('themes.json').themes
const presets = read('policy-presets.json').presets
// Offer codes (#275, D100): platform content like themes
const promoCodes = (() => { try { return read('promo-codes.json').codes } catch { return [] } })()
const catalogue = read('partners.json')
// Production's database (NUXT_SITE_ENV=production, set by migrate.yml's production job, D132)
// never gets test data: no stock photos, no test lodges, no test units
const production = process.env.NUXT_SITE_ENV === 'production'
const forChecks = process.argv.includes('--for-checks')
if (forChecks && production) {
  console.error('--for-checks loads test data: never in production')
  process.exit(2)
}
/** Whether test data with this end date is loaded today */
const live = until => forChecks || new Date().toISOString().slice(0, 10) < until
// Stock photos for testing (#193); the file goes when real photos come in (#50)
const stock = production ? null : (() => { try { return read('stock-photos.json') } catch { return null } })()
// Test lodges with published stays for testing the Stays door (#203); same date and fate as the stock photos
const testStays = production ? null : (() => { try { return read('test-stays.json') } catch { return null } })()

const url = process.env.NUXT_DATABASE_URL
if (!url) {
  console.error('NUXT_DATABASE_URL is not set')
  process.exit(2)
}

const client = new pg.Client({ connectionString: url })
const count = { themes: 0, themesKept: 0, presets: 0, codes: 0, hostCreated: 0, partnersCreated: 0, partnershipsCreated: 0, productsCreated: 0, stockPhotos: 0, morePhotos: 0, testLodges: 0, testUnits: 0, stayFits: 0, testPickups: 0, stayRates: 0, retiredUnits: 0, inStay: 0, testWalks: 0, scenes: 0, moved: 0 }
const json = v => JSON.stringify(v ?? null)

await client.connect()
try {
  await client.query('BEGIN')

  // Platform content: the repository wins, except for a theme published from
  // System → Themes (#124, D120): once it has a version there, the back office owns it
  const stockLive = stock && live(stock.stockUntil)
  for (const t of themes) {
    const { slug, name, status, order, booking, startDay, groupSize, policyPreset, defaultBundle, addOns, upsell, tokens, photoSet, ...own } = t
    // A stock hero photo for testing (#113), only where the theme names none of its own and only until
    // stockUntil; content is rewritten from the repository on every seed, so it goes by itself after that
    const stockHero = stockLive && !own.media?.photo ? stock.themeHeroes?.[slug] : null
    const content = stockHero ? { ...own, media: { ...(own.media ?? {}), photo: stockHero } } : own
    // The first day (#679, D294) is written only with a new theme: one already here keeps its own, which 0084 took from System → Planner
    const upsert = await client.query(
      `INSERT INTO theme (id, slug, name, status, sort_order, booking_mode, policy_preset_slug, group_size, default_bundle, add_ons, upsell, tokens, photo_set, content, start_day)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name, status = EXCLUDED.status, sort_order = EXCLUDED.sort_order,
         booking_mode = EXCLUDED.booking_mode, policy_preset_slug = EXCLUDED.policy_preset_slug,
         group_size = EXCLUDED.group_size, default_bundle = EXCLUDED.default_bundle, add_ons = EXCLUDED.add_ons,
         upsell = EXCLUDED.upsell, tokens = EXCLUDED.tokens, photo_set = EXCLUDED.photo_set,
         content = EXCLUDED.content, updated_at = now()
       WHERE NOT EXISTS (SELECT 1 FROM theme_version v WHERE v.theme_id = theme.id)
       RETURNING id`,
      [randomUUID(), slug, name, status, order ?? 0, booking ?? null, policyPreset ?? null, json(groupSize),
        json(defaultBundle ?? []), json(addOns ?? []), json(upsell), json(tokens ?? {}), photoSet ?? null, json(content), startDay ?? 6]
    )
    if (upsert.rowCount) count.themes++
    else count.themesKept++
  }
  for (const p of presets) {
    await client.query(
      `INSERT INTO policy_preset (id, slug, name, deposit_percent, balance_days_before, refund_tiers, free_date_changes, uses_partner_terms, wording)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name, deposit_percent = EXCLUDED.deposit_percent, balance_days_before = EXCLUDED.balance_days_before,
         refund_tiers = EXCLUDED.refund_tiers, free_date_changes = EXCLUDED.free_date_changes,
         uses_partner_terms = EXCLUDED.uses_partner_terms, wording = EXCLUDED.wording, updated_at = now()`,
      [randomUUID(), p.slug, p.name, p.depositPercent, p.balanceDaysBefore, json(p.refundTiers), p.freeDateChanges, p.usesPartnerTerms, json(p.wording)]
    )
    count.presets++
  }

  for (const c of promoCodes) {
    await client.query(
      `INSERT INTO promo_code (id, code, label, amounts, max_uses, starts_on, ends_on, active, min_spend)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (code) DO NOTHING`,
      [randomUUID(), c.code, c.label, json(c.amounts), c.maxUses, c.startsOn ?? null, c.endsOn ?? null, c.active !== false, json(c.minSpend ?? {})]
    )
    count.codes++
  }

  /**
   * More stock photos for a product seeded with fewer (#228): only while its
   * photos are still exactly the first ones from the seed file, so anything
   * set or reordered in the back office is never touched. Returns 1 if grown.
   */
  const growPhotos = async (slug, photos) => {
    const row = (await client.query('SELECT id, photos FROM product WHERE organization_id = $1 AND slug = $2', [host.id, slug])).rows[0]
    const now = Array.isArray(row?.photos) ? row.photos : null
    if (!now || !now.length || now.length >= photos.length) return 0
    const same = now.every((p, i) => p?.src === photos[i].src && p?.alt === photos[i].alt && (p?.credit ?? null) === (photos[i].credit ?? null))
    if (!same) return 0
    await client.query('UPDATE product SET photos = $1 WHERE id = $2', [json(photos), row.id])
    return 1
  }

  // Organisations: create only what is missing
  // Senchi was seeded 5 km too far north (#975). A saved product moves only if it still has exactly that point: a place set in the back office stays
  const movePlace = async (hostId, slug, place) => {
    if (!place) return
    const res = await client.query('UPDATE product SET lat = $1, lng = $2 WHERE organization_id = $3 AND slug = $4 AND lat = 6.2546 AND lng = 0.0839', [place.lat, place.lng, hostId, slug])
    count.moved += res.rowCount
  }
  const orgBySlug = async slug => (await client.query('SELECT id, is_host, is_partner FROM organization WHERE slug = $1', [slug])).rows[0]

  let host = await orgBySlug(catalogue.host.slug)
  if (!host) {
    const id = randomUUID()
    await client.query(
      `INSERT INTO organization (id, name, slug, is_host, joined_as, joined_via, host_since)
       VALUES ($1, $2, $3, true, 'host', 'platform', now())`,
      [id, catalogue.host.name, catalogue.host.slug]
    )
    host = { id }
    count.hostCreated++
  } else if (!host.is_host) {
    throw new Error(`Organisation /${catalogue.host.slug} exists but is not a host; fix it in System → Organisations`)
  }

  const a = catalogue.agreement
  for (const partner of catalogue.partners) {
    let org = await orgBySlug(partner.slug)
    if (!org) {
      const id = randomUUID()
      await client.query(
        `INSERT INTO organization (id, name, slug, is_partner, joined_as, joined_via, partner_since)
         VALUES ($1, $2, $3, true, 'partner', 'platform', now())`,
        [id, partner.name, partner.slug]
      )
      org = { id, is_partner: true }
      count.partnersCreated++
    } else if (!org.is_partner) {
      throw new Error(`Organisation /${partner.slug} exists but is not a partner; fix it in System → Organisations`)
    }

    await client.query(
      `INSERT INTO partner_profile (id, organization_id, partner_type) VALUES ($1, $2, $3)
       ON CONFLICT (organization_id) DO NOTHING`,
      [randomUUID(), org.id, partner.partnerType]
    )

    const inserted = await client.query(
      `INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis, rates_fixed_until,
         cancellation_scale, guest_data_days, rates_are_estimates)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true)
       ON CONFLICT (host_organization_id, partner_organization_id) DO NOTHING`,
      [randomUUID(), host.id, org.id, a.rateBasis, a.ratesFixedUntil, json(a.cancellationScale), a.guestDataDays]
    )
    count.partnershipsCreated += inserted.rowCount
    const { rows: [deal] } = await client.query(
      'SELECT id FROM partnership WHERE host_organization_id = $1 AND partner_organization_id = $2',
      [host.id, org.id]
    )

    for (const p of partner.products) {
      const res = await client.query(
        `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, price_basis,
           booking_mode, needs_licence, net_rate_pesewas, rate_is_estimate, meeting_point, duration_minutes, lat, lng, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true, $12, $13, $14, $15, 'draft')
         ON CONFLICT (organization_id, slug) DO NOTHING`,
        [randomUUID(), host.id, org.id, deal.id, p.key, p.kind, p.name, p.priceBasis, p.bookingMode,
          p.needsLicence ?? false, p.netRatePesewas, p.meetingPoint ?? null, p.durationMinutes ?? null, p.place?.lat ?? null, p.place?.lng ?? null]
      )
      count.productsCreated += res.rowCount
      await movePlace(host.id, p.key, p.place)
    }
  }

  // Test lodges (#203): each added once, published, only until stockUntil; never touched again
  if (testStays && live(testStays.stockUntil)) {
    const a = catalogue.agreement
    for (const lodge of testStays.lodges) {
      if (await orgBySlug(lodge.slug)) continue
      const orgId = randomUUID()
      await client.query(
        `INSERT INTO organization (id, name, slug, is_partner, joined_as, joined_via, partner_since)
         VALUES ($1, $2, $3, true, 'partner', 'platform', now())`,
        [orgId, lodge.name, lodge.slug]
      )
      await client.query('INSERT INTO partner_profile (id, organization_id, partner_type) VALUES ($1, $2, $3)', [randomUUID(), orgId, lodge.partnerType])
      const dealId = randomUUID()
      await client.query(
        `INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis, rates_fixed_until,
           cancellation_scale, guest_data_days, rates_are_estimates)
         VALUES ($1, $2, $3, $4, $5, $6, $7, false)`,
        [dealId, host.id, orgId, a.rateBasis, a.ratesFixedUntil, json(a.cancellationScale), a.guestDataDays]
      )
      const p = lodge.product
      const productId = randomUUID()
      await client.query(
        `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, description, price_basis,
           booking_mode, net_rate_pesewas, markup_percent, guest_price_pesewas, rate_is_estimate, min_guests, max_guests, included, excluded,
           photos, min_nights, rate_in_writing, terms_on_file, tested_on, status)
         VALUES ($1, $2, $3, $4, $5, 'stay_night', $6, $7, $8, $9, $10, $11, $12, false, $13, $14, $15, $16, $17, $18, true, true, current_date, 'published')`,
        [productId, host.id, orgId, dealId, p.slug, p.name, p.description, p.priceBasis, p.bookingMode, p.netRatePesewas, p.markupPercent,
          p.guestPricePesewas, p.minGuests, p.maxGuests, json(p.included), json(p.excluded), json(p.photos), p.minNights ?? 1]
      )
      for (const r of p.rules) {
        await client.query(
          'INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, min_nights, valid_from) VALUES ($1, $2, $3, $4, $5, $6, $7, current_date)',
          [randomUUID(), host.id, productId, r.daysOfWeek, r.startTimes, r.capacityPerSlot, r.minNights ?? null]
        )
      }
      for (const d of p.closedDates) {
        await client.query('INSERT INTO schedule_exception (id, organization_id, product_id, on_date, closed) VALUES ($1, $2, $3, $4, true)', [randomUUID(), host.id, productId, d])
      }
      count.testLodges += 1
    }
  }

  // A test driver with a published airport pick-up (#540, D262): added once, like the test lodges,
  // until stockUntil; the drive back for the flight home (#644) also where the driver is already there
  if (testStays?.pickups && live(testStays.stockUntil)) {
    const a = catalogue.agreement
    for (const driver of testStays.pickups) {
      const had = await orgBySlug(driver.slug)
      const orgId = had?.id ?? randomUUID()
      let dealId = had ? (await client.query('SELECT id FROM partnership WHERE host_organization_id = $1 AND partner_organization_id = $2', [host.id, orgId])).rows[0]?.id : null
      // A driver someone has taken off the host stays off
      if (had && !dealId) continue
      if (!had) {
        await client.query(
          `INSERT INTO organization (id, name, slug, is_partner, joined_as, joined_via, partner_since)
           VALUES ($1, $2, $3, true, 'partner', 'platform', now())`,
          [orgId, driver.name, driver.slug]
        )
        await client.query('INSERT INTO partner_profile (id, organization_id, partner_type) VALUES ($1, $2, $3)', [randomUUID(), orgId, driver.partnerType])
        dealId = randomUUID()
        await client.query(
          `INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis, rates_fixed_until,
             cancellation_scale, guest_data_days, rates_are_estimates)
           VALUES ($1, $2, $3, $4, $5, $6, $7, false)`,
          [dealId, host.id, orgId, a.rateBasis, a.ratesFixedUntil, json(a.cancellationScale), a.guestDataDays]
        )
      }
      for (const p of [driver.product, driver.dropoff]) {
        if (!p || (await client.query('SELECT 1 FROM product WHERE organization_id = $1 AND slug = $2', [host.id, p.slug])).rowCount) continue
        const productId = randomUUID()
        await client.query(
          `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, description, price_basis,
             booking_mode, net_rate_pesewas, markup_percent, guest_price_pesewas, rate_is_estimate, min_guests, max_guests, included, excluded,
             meeting_point, lat, lng, airport_pickup, bags_per_car, child_seats, pickup_wait_minutes, airport_dropoff, dropoff_lead_minutes, rate_in_writing, terms_on_file, tested_on, status)
           VALUES ($1, $2, $3, $4, $5, 'transfer', $6, $7, $8, $9, $10, $11, $12, false, $13, $14, $15, $16, $17, $18, $19, $23, $20, $21, $22, $24, $25, true, true, current_date, 'published')`,
          [productId, host.id, orgId, dealId, p.slug, p.name, p.description, p.priceBasis, p.bookingMode, p.netRatePesewas, p.markupPercent,
            p.guestPricePesewas, p.minGuests, p.maxGuests, json(p.included), json(p.excluded), p.meetingPoint, p.place.lat, p.place.lng, p.bagsPerCar, p.childSeats, p.pickupWaitMinutes ?? null, p === driver.product, p === driver.dropoff, p.dropoffLeadMinutes ?? null]
        )
        // Cars every day, so a booking holds them and needs no answer from the driver
        for (const r of p.rules ?? []) {
          await client.query(
            'INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES ($1, $2, $3, $4, $5, $6, current_date)',
            [randomUUID(), host.id, productId, r.daysOfWeek, r.startTimes, r.capacityPerSlot]
          )
      }
      count.testPickups += 1
      }
    }
  }

  // A test guide with a published walk and its treasure trail (#128, D306): added once, like the test lodges, until stockUntil
  if (testStays?.walks && live(testStays.stockUntil)) {
    const a = catalogue.agreement
    for (const guide of testStays.walks) {
      if (await orgBySlug(guide.slug)) continue
      const orgId = randomUUID()
      await client.query(
        `INSERT INTO organization (id, name, slug, is_partner, joined_as, joined_via, partner_since)
         VALUES ($1, $2, $3, true, 'partner', 'platform', now())`,
        [orgId, guide.name, guide.slug]
      )
      await client.query('INSERT INTO partner_profile (id, organization_id, partner_type) VALUES ($1, $2, $3)', [randomUUID(), orgId, guide.partnerType])
      const dealId = randomUUID()
      await client.query(
        `INSERT INTO partnership (id, host_organization_id, partner_organization_id, rate_basis, rates_fixed_until,
           cancellation_scale, guest_data_days, rates_are_estimates)
         VALUES ($1, $2, $3, $4, $5, $6, $7, false)`,
        [dealId, host.id, orgId, a.rateBasis, a.ratesFixedUntil, json(a.cancellationScale), a.guestDataDays]
      )
      const p = guide.product
      const productId = randomUUID()
      await client.query(
        `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, description, price_basis,
           booking_mode, net_rate_pesewas, markup_percent, guest_price_pesewas, rate_is_estimate, min_guests, max_guests, included, excluded,
           photos, meeting_point, duration_minutes, lat, lng, rate_in_writing, terms_on_file, tested_on, status)
         VALUES ($1, $2, $3, $4, $5, 'experience', $6, $7, $8, $9, $10, $11, $12, false, $13, $14, $15, $16, $17, $18, $19, $20, $21, true, true, current_date, 'published')`,
        [productId, host.id, orgId, dealId, p.slug, p.name, p.description, p.priceBasis, p.bookingMode, p.netRatePesewas, p.markupPercent,
          p.guestPricePesewas, p.minGuests, p.maxGuests, json(p.included), json(p.excluded), json(p.photos), p.meetingPoint, p.durationMinutes, p.place.lat, p.place.lng]
      )
      for (const r of p.rules) {
        await client.query(
          'INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES ($1, $2, $3, $4, $5, $6, current_date)',
          [randomUUID(), host.id, productId, r.daysOfWeek, r.startTimes, r.capacityPerSlot]
        )
      }
      await client.query('INSERT INTO trail (id, organization_id, product_id, draft, live, published_at) VALUES ($1, $2, $3, $4, $4, now())', [randomUUID(), host.id, productId, json(p.trail)])
      count.testWalks += 1
    }
  }

  // Senchi's own units as test stays (#207): the host supplies them, so no partnership; each added once, until hostUnitsUntil (#209: the flats stay test listings until 2028)
  if (testStays?.hostUnits && live(testStays.hostUnitsUntil)) {
    const addedUnits = []
    for (const p of testStays.hostUnits) {
      const exists = await client.query('SELECT 1 FROM product WHERE organization_id = $1 AND slug = $2', [host.id, p.slug])
      if (exists.rowCount) continue
      const productId = randomUUID()
      await client.query(
        `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, description, price_basis,
           booking_mode, net_rate_pesewas, markup_percent, guest_price_pesewas, rate_is_estimate, min_guests, max_guests, included, excluded,
           photos, stay_fit, part_of_product_id, rate_in_writing, terms_on_file, tested_on, status)
         VALUES ($1, $2, $2, NULL, $3, 'stay_night', $4, $5, $6, $7, $8, $9, $10, true, $11, $12, $13, $14, $15, $16,
           (SELECT id FROM product WHERE organization_id = $2 AND slug = $17), true, true, current_date, 'published')`,
        [productId, host.id, p.slug, p.name, p.description, p.priceBasis, p.bookingMode, p.netRatePesewas, p.markupPercent,
          p.guestPricePesewas, p.minGuests, p.maxGuests, json(p.included), json(p.excluded), json(p.photos), json(p.fit), p.partOf ?? null]
      )
      for (const r of p.rules) {
        await client.query(
          'INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES ($1, $2, $3, $4, $5, $6, current_date)',
          [randomUUID(), host.id, productId, r.daysOfWeek, r.startTimes, r.capacityPerSlot]
        )
      }
      count.testUnits += 1
      addedUnits.push(p.slug)
    }
    // The two units the F4 and F5 split replaced (#274, D314) come off sale in the run that adds the new ones, and only then:
    // a host who puts one back on sale keeps it. Bookings already made on them stay
    if (addedUnits.includes('senchi-f5')) {
      const off = await client.query(`UPDATE product SET status = 'unpublished' WHERE organization_id = $1 AND slug = ANY($2) AND status = 'published'`, [host.id, testStays.retiredUnits])
      count.retiredUnits += off.rowCount
    }
    // Where each test stay is (#131), only where it was never set (the back office wins once it sets one)
    for (const p of [...testStays.lodges.map(l => l.product), ...testStays.hostUnits]) {
      if (!p.place) continue
      await client.query('UPDATE product SET lat = $1, lng = $2 WHERE organization_id = $3 AND slug = $4 AND lat IS NULL AND lng IS NULL', [p.place.lat, p.place.lng, host.id, p.slug])
      await movePlace(host.id, p.slug, p.place)
    }
    // The units that came off sale keep their bookings, so they move too
    for (const slug of testStays.retiredUnits) await movePlace(host.id, slug, testStays.hostUnits[0].place)
    // Who each test stay suits, only where it was never set (the back office wins once it sets one)
    for (const p of [...testStays.lodges.map(l => l.product), ...testStays.hostUnits]) {
      if (!p.fit) continue
      const res = await client.query('UPDATE product SET stay_fit = $1 WHERE organization_id = $2 AND slug = $3 AND stay_fit IS NULL', [json(p.fit), host.id, p.slug])
      count.stayFits += res.rowCount
    }
  }

  // Weekend and peak rates on test stays (#209, D313): only where the weekday rate is still the file's and nobody has saved the stay's rates in the back office, which wins from then on, even to take them off
  if (testStays?.hostUnits && live(testStays.hostUnitsUntil)) {
    for (const p of testStays.hostUnits) {
      if (!p.rates) continue
      const r = p.rates
      const res = await client.query(
        `UPDATE product SET weekend_nights = $1, weekend_rate_pesewas = $2, weekend_guest_price_pesewas = $3, peak_rate_pesewas = $4, peak_guest_price_pesewas = $5, peak_dates = $6
         WHERE organization_id = $7 AND slug = $8 AND price_basis = 'night' AND net_rate_pesewas = $9 AND guest_price_pesewas = $10
           AND weekend_rate_pesewas IS NULL AND peak_rate_pesewas IS NULL AND peak_dates = '[]'::jsonb
           AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.target_type = 'product' AND a.target_id = product.id::text AND a.details LIKE '%weekendRatePesewas%')`,
        [r.weekendNights, r.weekendRatePesewas, r.weekendGuestPricePesewas, r.peakRatePesewas, r.peakGuestPricePesewas, json(r.peakDates), host.id, p.slug, p.netRatePesewas, p.guestPricePesewas]
      )
      count.stayRates += res.rowCount
    }
  }

  // The in-stay menu and the flats' cards for testing (#66, D309): each made once, only on the menu, until stockUntil
  if (testStays?.inStay && live(testStays.stockUntil)) {
    for (const p of testStays.inStay.menu) {
      const exists = await client.query('SELECT 1 FROM product WHERE organization_id = $1 AND slug = $2', [host.id, p.slug])
      if (exists.rowCount) {
        // Made before a ride had vehicles to choose from (#1012, D419)
        if (p.ride) await client.query('UPDATE product SET vehicle = $3, ride = $4 WHERE organization_id = $1 AND slug = $2 AND vehicle IS NULL AND ride IS NULL AND kind = \'transfer\' AND price_basis = \'car\' AND max_guests IS NOT NULL', [host.id, p.slug, p.vehicle, p.ride])
        continue
      }
      const productId = randomUUID()
      await client.query(
        `INSERT INTO product (id, organization_id, supplier_organization_id, partnership_id, slug, kind, name, description, price_basis, booking_mode, net_rate_pesewas, markup_percent,
           guest_price_pesewas, rate_is_estimate, notice_hours, min_guests, max_guests, vehicle, ride, photos, rate_in_writing, terms_on_file, tested_on, in_stay, status)
         VALUES ($1, $2, $2, NULL, $3, $4, $5, $6, $7, 'instant', $8, $9, $10, true, $11, $12, $13, $14, $15, '[]', true, true, current_date, 'only', 'published')`,
        [productId, host.id, p.slug, p.kind, p.name, p.description, p.priceBasis, p.netRatePesewas, p.markupPercent, p.guestPricePesewas, p.noticeHours, p.minGuests, p.maxGuests, p.vehicle ?? null, p.ride ?? null]
      )
      for (const r of p.rules) {
        await client.query(
          'INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from) VALUES ($1, $2, $3, $4, $5, $6, current_date)',
          [randomUUID(), host.id, productId, r.daysOfWeek, r.startTimes, r.capacityPerSlot]
        )
      }
      count.inStay += 1
    }
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    for (const u of testStays.inStay.units) {
      const res = await client.query(
        `INSERT INTO stay_unit (id, organization_id, product_id, label, code) SELECT $1, organization_id, id, $2, $3 FROM product WHERE organization_id = $4 AND slug = $5
         ON CONFLICT (product_id) DO NOTHING`,
        [randomUUID(), u.label, Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join(''), host.id, u.product]
      )
      count.inStay += res.rowCount
    }
  }

  // Stock photos fill only products whose photos were never set (null; [] is none on purpose), and only until stockUntil (#193)
  if (stockLive) {
    for (const [slug, photos] of Object.entries(stock.photos)) {
      const res = await client.query(
        `UPDATE product SET photos = $1 WHERE organization_id = $2 AND slug = $3 AND photos IS NULL`,
        [json(photos), host.id, slug]
      )
      count.stockPhotos += res.rowCount
      count.morePhotos += await growPhotos(slug, photos)
    }
  }
  // Places to look around (#137) from the same stock photos, only where never set (null; [] is none on purpose)
  if (stockLive) {
    for (const [slug, scenes] of Object.entries(stock.scenes ?? {})) {
      const res = await client.query('UPDATE product SET scenes = $1 WHERE organization_id = $2 AND slug = $3 AND scenes IS NULL', [json(scenes), host.id, slug])
      count.scenes += res.rowCount
    }
  }
  // More photos for the test stays seeded with one or two (#228), same rule
  if (testStays && live(testStays.stockUntil)) {
    for (const p of [...testStays.lodges.map(l => l.product), ...(testStays.hostUnits ?? [])]) count.morePhotos += await growPhotos(p.slug, p.photos)
  }

  await client.query('COMMIT')
} catch (e) {
  await client.query('ROLLBACK')
  console.error(`Seeding failed, nothing changed: ${e.message}`)
  process.exitCode = 1
} finally {
  await client.end()
}

if (!process.exitCode) {
  console.log(`Seeded${production ? ' (production: no test data)' : ''}: ${count.themes} themes (${count.themesKept} kept as published in System → Themes), ${count.presets} presets and ${count.codes} offer codes upserted; created ${count.hostCreated} host, ${count.partnersCreated} partners, ${count.partnershipsCreated} partnerships, ${count.productsCreated} products; stock photos on ${count.stockPhotos}, more photos on ${count.morePhotos}; test lodges ${count.testLodges}; Senchi test units ${count.testUnits}; stay fits ${count.stayFits}; test pick-ups ${count.testPickups}; stay rates ${count.stayRates}; test units off sale ${count.retiredUnits}; in-stay menu and cards ${count.inStay}; test walks ${count.testWalks}; look-around places on ${count.scenes}`)
}
