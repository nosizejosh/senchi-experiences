#!/usr/bin/env node
/**
 * Draws the brand's files from the one drawing in
 * layers/themes/shared/utils/brandMark.ts (#870, D355):
 *
 * - layers/themes/design/logo/*.svg: the mark, for design work and print;
 * - public/icons/*.png and public/favicon.ico: the app's icons.
 *
 * Usage, after a change to brandMark.ts or the design tokens' lagoon, sun or
 * ember: node scripts/brand-icons.mjs (needs Chrome: CHROME_PATH, as axe-check).
 * The wordmark files beside the marks are the name in outlines, drawn once per
 * name (docs/code/25-design-system.md). tests/unit/themes/brand-mark.test.ts
 * fails when a mark file is out of date.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { BRAND_MARK, MARK_BOX } from '../layers/themes/shared/utils/brandMark.ts'

const root = join(fileURLToPath(import.meta.url), '../..')
const tokens = JSON.parse(readFileSync(join(root, 'layers/themes/design/tokens.json'), 'utf8'))
const token = (name) => {
  const v = tokens.color.tokens.find(t => t.name === name).value
  return typeof v === 'string' ? v : v.guest
}
const LAGOON = token('lagoon-deep')
const SUN = token('sun')
const EMBER = token('primary')
const INK = token('ink')

const draw = (m, people, bang) => `<path d="${m.heads}" fill="${people}"/><path d="${m.shoulders}" fill="none" stroke="${people}" stroke-width="${m.stroke}" stroke-linecap="round"/>${m.bang ? `<path d="${m.bang}" fill="${bang}"/>` : ''}`
const svg = (box, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>\n`
/** Android may crop to a circle four fifths across: the mark stays inside it (the test checks) */
export const MASKABLE_SCALE = 0.78

/** An icon: the mark on lagoon. `scale` leaves room for a crop (Android's safe circle), `round` rounds the corners */
export const icon = (m, scale, round = 0) => svg('0 0 512 512', `<rect width="512" height="512"${round ? ` rx="${round}"` : ''} fill="${LAGOON}"/><g transform="translate(${256 * (1 - scale)} ${256 * (1 - scale)}) scale(${scale})">${draw(m, '#ffffff', SUN)}</g>`)

/** The SVG files, by name: the test compares them with what is committed */
export const files = {
  'mark.svg': svg(MARK_BOX, draw(BRAND_MARK.full, LAGOON, EMBER)),
  'mark-on-colour.svg': svg(MARK_BOX, draw(BRAND_MARK.full, '#ffffff', SUN)),
  'mark-small.svg': svg(MARK_BOX, draw(BRAND_MARK.small, LAGOON, EMBER)),
  'mark-calm.svg': svg(MARK_BOX, draw(BRAND_MARK.calm, INK, INK)),
  'icon.svg': icon(BRAND_MARK.full, 0.93, 112)
}

/** An .ico holding PNGs, which every browser reads */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  let at = head.length
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i
    head[o] = size
    head[o + 1] = size
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(data.length, o + 8)
    head.writeUInt32LE(at, o + 12)
    at += data.length
  })
  return Buffer.concat([head, ...pngs.map(p => p.data)])
}

async function main() {
  mkdirSync(join(root, 'layers/themes/design/logo'), { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'layers/themes/design/logo', name), text)
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  const page = await browser.newPage()
  const png = async (text, size) => {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${text}`)
    return page.screenshot({ omitBackground: true })
  }
  const { full, small } = BRAND_MARK
  const out = (name, data) => writeFileSync(join(root, 'public', name), data)
  // The phone rounds these itself, so their corners are square
  out('icons/icon-192.png', await png(icon(full, 0.93), 192))
  out('icons/icon-512.png', await png(icon(full, 0.93), 512))
  out('icons/apple-touch-icon.png', await png(icon(full, 0.93), 180))
  out('icons/icon-maskable-512.png', await png(icon(full, MASKABLE_SCALE), 512))
  const tabs = []
  for (const size of [16, 32, 48]) tabs.push({ size, data: await png(icon(small, 1, 96), size) })
  out('favicon.ico', ico(tabs))
  await browser.close()
  console.log('wrote layers/themes/design/logo and public/icons, public/favicon.ico')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
