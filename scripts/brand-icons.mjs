#!/usr/bin/env node
/**
 * Draws the brand's files from the one drawing in
 * layers/themes/shared/utils/brandMark.ts (#917, D385):
 *
 * - layers/themes/design/logo/*.svg: the mark, for design work and print;
 * - public/icons/*.png and public/favicon.ico: the app's icons.
 *
 * Usage, after a change to brandMark.ts or the design tokens' lagoon, sun or
 * ember: node scripts/brand-icons.mjs (needs Chrome: CHROME_PATH, as axe-check).
 * The name's outlines are drawn once per name, in wordmark.svg and short.svg
 * (docs/code/25-design-system.md): the script keeps them, sets the mark beside
 * them and writes the other colours. tests/unit/themes/brand-mark.test.ts fails
 * when a file or an icon is out of date.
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

/** The G and its pin in one colour, the dot in another; the calm mark is the G alone */
const draw = (m, main, dot) => `<path d="${m.letter}${m.pin}" fill="${main}"/>${m.dot ? `<path d="${m.dot}" fill="${dot}"/>` : ''}`
const svg = (box, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>\n`
/** Android may crop to a circle four fifths across: the mark stays inside it (the test checks) */
export const MASKABLE_SCALE = 0.74

/** The home screen's icon: room on every side of the mark */
const ICON_SCALE = 0.86

/** An icon: the mark on lagoon. `scale` leaves room for a crop (Android's safe circle), `round` rounds the corners */
export const icon = (m, scale, round = 0) => svg('0 0 512 512', `<rect width="512" height="512"${round ? ` rx="${round}"` : ''} fill="${LAGOON}"/><g transform="translate(${256 * (1 - scale)} ${256 * (1 - scale)}) scale(${scale})">${draw(m, '#ffffff', SUN)}</g>`)

/** The name in outlines: the one path after the mark's group. Anything else would lose part of a name, so it stops here */
export const nameIn = (text, file) => {
  const found = text.match(/<\/g>\s*<path d="([^"]+)" fill="#[0-9a-f]{6}"\/>\s*<\/svg>\s*$/)
  if (!found) throw new Error(`${file}: the name must be one path with a fill, right after the mark's </g> (docs/code/25-design-system.md)`)
  return found[1]
}
const outlines = file => nameIn(readFileSync(join(root, 'layers/themes/design/logo', file), 'utf8'), file)
const NAME = outlines('wordmark.svg')
const SHORT = outlines('short.svg')
/** The mark, then the name. `x` is where the mark's box starts, `end` where the name ends, both on the outlines' own grid */
const lockup = (name, m, tall, x, end, main, dot, words) => {
  const [bx, by, , bh] = MARK_BOX.split(' ').map(Number)
  const s = tall / bh
  const at = v => Math.round(v * 100) / 100
  return svg(`${x} 0 ${end - x} ${tall}`, `<g transform="translate(${at(x - bx * s)} ${at(-by * s)}) scale(${Math.round(s * 1e4) / 1e4})">${draw(m, main, dot)}</g><path d="${name}" fill="${words}"/>`)
}
const wordmark = (m, main, dot, words) => lockup(NAME, m, 420, 74, 1300, main, dot, words)
const short = (main, dot, words) => lockup(SHORT, BRAND_MARK.small, 270, 64, 1380, main, dot, words)

/** The SVG files, by name: the test compares them with what is committed */
export const files = {
  'wordmark.svg': wordmark(BRAND_MARK.full, LAGOON, EMBER, INK),
  'wordmark-on-colour.svg': wordmark(BRAND_MARK.full, '#ffffff', SUN, '#ffffff'),
  'wordmark-white.svg': wordmark(BRAND_MARK.full, '#ffffff', '#ffffff', '#ffffff'),
  'wordmark-calm.svg': wordmark(BRAND_MARK.calm, INK, INK, INK),
  'short.svg': short(LAGOON, EMBER, INK),
  'short-on-colour.svg': short('#ffffff', SUN, '#ffffff'),
  'mark.svg': svg(MARK_BOX, draw(BRAND_MARK.full, LAGOON, EMBER)),
  'mark-on-colour.svg': svg(MARK_BOX, draw(BRAND_MARK.full, '#ffffff', SUN)),
  'mark-white.svg': svg(MARK_BOX, draw(BRAND_MARK.full, '#ffffff', '#ffffff')),
  'mark-small.svg': svg(MARK_BOX, draw(BRAND_MARK.small, LAGOON, EMBER)),
  'mark-calm.svg': svg(MARK_BOX, draw(BRAND_MARK.calm, INK, INK)),
  'mark-calm-white.svg': svg(MARK_BOX, draw(BRAND_MARK.calm, '#ffffff', '#ffffff')),
  'icon.svg': icon(BRAND_MARK.full, ICON_SCALE, 112)
}

/** The app's icons and their sizes. The phone rounds these itself, so their corners are square */
export const icons = {
  'icon-192.png': { size: 192, text: icon(BRAND_MARK.full, ICON_SCALE) },
  'icon-512.png': { size: 512, text: icon(BRAND_MARK.full, ICON_SCALE) },
  'apple-touch-icon.png': { size: 180, text: icon(BRAND_MARK.full, ICON_SCALE) },
  'icon-maskable-512.png': { size: 512, text: icon(BRAND_MARK.full, MASKABLE_SCALE) }
}
/** The browser tab's icon, at each size in favicon.ico */
export const TAB_SIZES = [16, 32, 48]
export const tabIcon = icon(BRAND_MARK.small, 1, 96)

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
  const out = (name, data) => writeFileSync(join(root, 'public', name), data)
  for (const [name, { size, text }] of Object.entries(icons)) out(`icons/${name}`, await png(text, size))
  const tabs = []
  for (const size of TAB_SIZES) tabs.push({ size, data: await png(tabIcon, size) })
  out('favicon.ico', ico(tabs))
  await browser.close()
  console.log('wrote layers/themes/design/logo and public/icons, public/favicon.ico')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
