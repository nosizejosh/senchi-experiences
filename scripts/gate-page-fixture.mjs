#!/usr/bin/env node
/**
 * Pins a gate, with its photo, for one product on sale (#1307, D484) and
 * prints the address of its link, so the Lighthouse gate measures the page a
 * guest opens at the roadside, and the product's page with the way in on it.
 *
 * Usage: node scripts/gate-page-fixture.mjs <product slug>
 * For CI and local builds with the local file store, run where the server's
 * uploads folder is. Leaves the gate there. Refuses NODE_ENV=production.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import sharp from 'sharp'

const slug = process.argv[2]
const { NUXT_DATABASE_URL: url } = process.env
if (process.env.NODE_ENV === 'production' || !slug || !url || !/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.error('Needs a product slug and a local NUXT_DATABASE_URL, and never NODE_ENV=production')
  process.exit(2)
}
const db = new pg.Client({ connectionString: url })
await db.connect()
const p = (await db.query(`SELECT p.id, p.organization_id, o.slug AS business FROM product p JOIN organization o ON o.id = p.supplier_organization_id WHERE p.slug = $1 AND p.status = 'published' LIMIT 1`, [slug])).rows[0]
if (!p) throw new Error(`${slug} isn't on sale here`)
const id = randomUUID()
// As much detail as a wall and leaves, so each file is as heavy as a real one
const scene = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).resize(1600, 1200).blur(1.2).png().toBuffer()
const dir = join(process.env.UPLOADS_DIR ?? 'uploads', 'photos', id)
mkdirSync(dir, { recursive: true })
for (const w of [480, 750, 1600]) writeFileSync(join(dir, `${w}.webp`), await sharp(scene).resize({ width: w }).webp({ quality: 72, effort: 5 }).toBuffer())
await db.query('DELETE FROM gate WHERE product_id = $1', [p.id])
await db.query(`INSERT INTO gate (id, organization_id, kind, product_id, lat, lng, within_metres, landmark, landmark_lat, landmark_lng, landmark_within, place, side, from_town, to_town, look, photo_id, spot_x, spot_y, checked_on, checked_by)
  VALUES ($1, $2, 'product', $3, 6.20361, 0.08912, 6, 'Total station', 6.20286, 0.08912, 5, 'after', 'left', 'Accra', 'Akosombo', 'Blue gate. Hoot twice', $4, 50, 55, current_date, 'host')`, [randomUUID(), p.organization_id, p.id, id])
await db.end()
console.log(`/at/${p.business}/${slug}`)
