#!/usr/bin/env node
/**
 * The guide with something in it (#1128, D514), for Lighthouse, axe and a look
 * by hand: an area with eight places at every step, one of them on sale, one
 * found by a spotter, and an area only just started. Everything in it is made
 * up. Switches the guide on and prints the addresses of the way in, a place
 * that can't be booked, one that can, and the new area.
 *
 * Usage: node scripts/guide-page-fixture.mjs [--off]
 * --off takes it all away again. For CI and local databases only.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'

const { NUXT_DATABASE_URL: url } = process.env
if (process.env.NODE_ENV === 'production' || !url || !/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.error('Needs a local NUXT_DATABASE_URL, and never NODE_ENV=production')
  process.exit(2)
}
const db = new pg.Client({ connectionString: url })
await db.connect()
const q = async (sql, params) => (await db.query(sql, params)).rows
/** What marks a row as ours */
const MARK = 'Made by scripts/guide-page-fixture.mjs'
const AREAS = ['Senchi to Akosombo', 'Ada']
const org = (await q('SELECT id FROM organization WHERE is_platform'))[0].id
await q('DELETE FROM tip WHERE message_key = $1', [MARK])
await q('DELETE FROM tip_spotter WHERE contact_hash = $1', [MARK])
await q('DELETE FROM atlas_entry WHERE source_note = $1', [MARK])
await q('DELETE FROM field_area WHERE organization_id = $1 AND guide_slug = ANY($2) AND NOT EXISTS (SELECT 1 FROM field_prospect p WHERE p.area_id = field_area.id)', [org, ['senchi-to-akosombo', 'ada']])
await q(`DELETE FROM platform_setting WHERE key = 'rules.guide'`)
if (process.argv.includes('--off')) {
  await db.end()
  console.log('The guide is off, and empty')
  process.exit(0)
}

const [area] = (await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres, guide_slug) VALUES ($1, $2, $3, 6.25, 0.07, 9000, 'senchi-to-akosombo'), ($4, $2, $5, 5.79, 0.63, 9000, 'ada') RETURNING id`, [randomUUID(), org, AREAS[0], randomUUID(), AREAS[1]]))
/** The first thing on sale that isn't somewhere to sleep or a drive */
const product = (await q(`SELECT id FROM product WHERE status = 'published' AND kind IN ('experience', 'day_pass') ORDER BY slug LIMIT 1`))[0]
const PLACES = [
  { slug: 'gorge-walk-at-first-light', kind: 'nature', at: [6.285, 0.058], months: [], days: [0, 6], tried: '2026-12-12', product: product?.id, title: 'Gorge walk at first light', lead: 'Two hours on foot above the Volta with a guide who grew up on it, near Akosombo.', story: 'You set off before the sun is over the hills and climb while it is still cool.\nAt the top you can see the dam, the lake behind it and the bridge far below. You eat breakfast up there and walk down the easy way.', howLong: 'About two hours' },
  { slug: 'night-fishing-with-lamps', kind: 'water', at: [6.2231, 0.0894], months: [11, 12, 1, 2, 3], days: [5, 6], checked: true, tip: 'Yaw', title: 'Night fishing with lamps', lead: 'Go out on the Volta after dark with a fisherman and his lamps, near Senchi.', story: 'The boats go out once it is fully dark. A lamp hangs over the side and the fish come up to the light. You cast a net yourself, or hold the lamp and watch.\nWhat you catch is grilled on the bank afterwards.', howLong: 'About three hours' },
  { slug: 'sandbank-picnic-by-boat', kind: 'water', at: [6.2331, 0.0934], months: [12, 1, 2], days: [0, 6], tried: '2026-12-19', title: 'Sandbank picnic by boat', lead: 'A wooden boat to a sandbank in the middle of the river, with lunch, from Atimpoku.', story: 'The boat drops you on the sand when the river is low. There is shade from an awning and the water is shallow enough to sit in.\nLunch is fish and banku, cooked before you leave.', howLong: 'Half a day' },
  { slug: 'net-mending-with-a-fishing-family', kind: 'craft', at: [6.2291, 0.0871], months: [], days: [1, 3], checked: true, title: 'Net mending with a fishing family', lead: 'Sit with a family on the bank near Atimpoku and learn the knots that hold a net together.', story: 'They mend in the morning, while the boats are in. You are given a torn stretch and shown the knot until yours holds.\nYou keep the piece you mended.', howLong: 'About an hour' },
  { slug: 'palm-wine-at-the-tappers-farm', kind: 'food', at: [6.2122, 0.0761], months: [], days: [], title: 'Palm wine at the tapper\'s farm', lead: 'Taste palm wine the hour it is tapped, on the farm it comes from, near Senchi.', story: 'The tapper goes up at dawn and you drink what he brings down, sweet first and stronger as the day warms.\nHe shows you how the cut is made and why he leaves some trees alone.', howLong: null },
  { slug: 'lunch-cooked-on-three-stones', kind: 'food', at: [6.2912, 0.0482], months: [], days: [6], checked: true, title: 'Lunch cooked on three stones', lead: 'Cook lunch over a wood fire with a woman who sells it every market day, near Akosombo.', story: 'You start with the pepper and the grinding stone. Everything goes in one pot, and you eat it where you cooked it.\nTell me what you don\'t eat and she cooks round it.', howLong: 'About three hours' },
  { slug: 'an-evening-of-drumming', kind: 'culture', at: [6.2271, 0.0802], months: [], days: [5], title: 'An evening of drumming', lead: 'Three drummers, one evening, and a drum for you, near Atimpoku.', story: 'They play first, so you hear what the drums say to each other. Then you take the smallest and hold one line while they play over it.\nIt ends when the neighbours start to dance.', howLong: 'An evening' },
  { slug: 'pepper-rows-before-the-heat', kind: 'farm', at: [6.1852, 0.0712], months: [5, 6, 7], days: [], title: 'Pepper rows before the heat', lead: 'Pick peppers and garden eggs with a farmer, and take home what you picked, near Kpong.', story: 'The rows are picked before eight, while the leaves are still wet. You are shown which ones are ready by the feel of them.\nThere is tea under the mango tree afterwards.', howLong: 'A morning' }
]
for (const [i, p] of PLACES.entries()) {
  const id = randomUUID()
  const tried = p.tried ?? null
  await q(`INSERT INTO atlas_entry (id, organization_id, source, source_note, name, category, lat, lng, contact_name, contact_phone, consent, consent_on, months, days, verified_on, tried_on, tried_result, product_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Nobody Real', $9, 'yes', current_date - 20, $10, $11, $12, $13, $14, $15)`, [id, org, p.tip ? 'tip' : 'office', MARK, `${p.title}, made up`, p.kind, ...p.at, `+2332499900${String(i).padStart(2, '0')}`, JSON.stringify(p.months), JSON.stringify(p.days), p.checked || tried ? '2026-12-01' : null, tried, tried && 'good', p.product ?? null])
  await q(`INSERT INTO guide_page (id, organization_id, entry_id, slug, title, lead, story, how_long, published_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() - make_interval(mins => $9))`, [randomUUID(), org, id, p.slug, p.title, p.lead, p.story, p.howLong, i])
  if (!p.tip) continue
  const spotter = randomUUID()
  await q('INSERT INTO tip_spotter (id, organization_id, contact, contact_hash, credit_name) VALUES ($1, $2, $3, $4, $5)', [spotter, org, '+233249990099', MARK, p.tip])
  await q(`INSERT INTO tip (id, organization_id, spotter_id, message_key, name, atlas_entry_id, verdict, judged_at) VALUES ($1, $2, $3, $4, $5, $6, 'new', now())`, [randomUUID(), org, spotter, MARK, p.title, id])
}
await q(`INSERT INTO platform_setting (key, value) VALUES ('rules.guide', '{"guide":"on"}')`)
if (!area) throw new Error('no area made')
await db.end()
console.log('/guide /guide/night-fishing-with-lamps /guide/gorge-walk-at-first-light /guide/in/ada')
