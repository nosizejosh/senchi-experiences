#!/usr/bin/env node
/**
 * Puts five uploaded photos on one product on sale (#744, D324), so the
 * Lighthouse gate measures a page with photos of our own: it blocks
 * Unsplash, and a page whose photos were all fetched beside the cover once
 * scored 82 with no gate to say so.
 *
 * Usage: node scripts/photo-page-fixture.mjs <product slug>
 * For CI and local builds with the local file store, run where the server's
 * uploads folder is. Leaves the photos there. Refuses NODE_ENV=production.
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
const WIDTHS = [480, 750, 1080, 1600] // OWN_PHOTO_WIDTHS
const db = new pg.Client({ connectionString: url })
await db.connect()
const p = (await db.query(`SELECT p.id, p.organization_id, d.id AS deal, d.partner_organization_id AS partner FROM product p JOIN partnership d ON d.host_organization_id = p.organization_id WHERE p.slug = $1 AND p.status = 'published' ORDER BY d.created_at LIMIT 1`, [slug])).rows[0]
if (!p) throw new Error(`${slug} isn't on sale here`)
const listing = randomUUID()
await db.query(`INSERT INTO partner_listing (id, organization_id, partner_organization_id, partnership_id, product_id, kind, status, details, rate_basis) VALUES ($1, $2, $3, $4, $5, 'change', 'accepted', '{}', 'net_rate')`, [listing, p.organization_id, p.partner, p.deal, p.id])
const photos = []
for (let i = 1; i <= 5; i++) {
  const id = randomUUID()
  // As much detail as a photo of leaves, so each file is as heavy as a real one
  const scene = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).resize(1600, 1200).blur(1.2).png().toBuffer()
  const dir = join(process.env.UPLOADS_DIR ?? 'uploads', 'photos', id)
  mkdirSync(dir, { recursive: true })
  const sizes = []
  for (const w of WIDTHS) {
    const b = await sharp(scene).resize({ width: w }).webp({ quality: 72, effort: 5 }).toBuffer()
    writeFileSync(join(dir, `${w}.webp`), b)
    sizes.push(`${w}: ${Math.round(b.length / 1024)} KB`)
  }
  if (i === 1) console.log(sizes.join(', '))
  await db.query(`INSERT INTO product_photo (id, organization_id, partner_organization_id, listing_id) VALUES ($1, $2, $3, $4)`, [id, p.organization_id, p.partner, listing])
  photos.push({ src: `/api/photos/${id}/1600.webp`, alt: `The gorge, photo ${i}` })
}
await db.query(`UPDATE product SET photos = $2 WHERE id = $1`, [p.id, JSON.stringify(photos)])
await db.end()
console.log(`${slug}: ${photos.length} uploaded photos`)
